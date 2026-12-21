import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Client, setup, signup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const follow = (a: Client, b: Client) => a.req("POST", "/follows", { targetType: "user", targetId: b.id });
async function mutual(name1 = "Asha", name2 = "Bala") {
  const a = await signup(ctx.app, ctx.sql, { name: name1 });
  const b = await signup(ctx.app, ctx.sql, { name: name2 });
  await follow(a, b);
  await follow(b, a);
  return { a, b };
}

describe("Direct messages (17 Dec): only between people who follow each other", () => {
  it("lets mutual followers chat, with unread counts and an inbox", async () => {
    const { a, b } = await mutual();
    expect((await a.req("GET", `/users/${b.id}`)).body.viewerCanMessage).toBe(true);
    expect((await a.req("GET", "/messages/contacts")).body.map((p: any) => p.id)).toEqual([b.id]);

    const s = await a.req("POST", `/messages/with/${b.id}`, { body: "Hi Bala, loved your talk on Kafka." });
    expect(s.status).toBe(201);
    expect(s.body.mine).toBe(true);
    await a.req("POST", `/messages/with/${b.id}`, { body: "Call me on 98450 12345 if you have time." }); // phone numbers are fine in a private chat

    expect((await b.req("GET", "/me")).body.unreadMessages).toBe(1); // one chat with unread messages
    expect((await a.req("GET", "/me")).body.unreadMessages).toBe(0); // my own messages are not unread
    const inbox = (await b.req("GET", "/messages")).body;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ unread: 2, canMessage: true, other: { id: a.id, name: "Asha" }, lastMessage: { mine: false } });

    const chat = (await b.req("GET", `/messages/with/${a.id}`)).body;
    expect(chat.canMessage).toBe(true);
    expect(chat.messages.map((m: any) => m.body)).toEqual(["Hi Bala, loved your talk on Kafka.", "Call me on 98450 12345 if you have time."]);
    expect(chat.messages.every((m: any) => !m.mine)).toBe(true);
    expect((await b.req("GET", "/messages/unread")).body.chats).toBe(0); // opening the chat marks it read

    const reply = await b.req("POST", `/messages/with/${a.id}`, { body: "Thanks! Happy to chat." });
    expect(reply.status).toBe(201);
    expect((await a.req("GET", "/messages")).body[0].unread).toBe(1);
    // Only one chat per pair, whoever writes first.
    expect((await ctx.sql`SELECT count(*)::int AS n FROM conversations`)[0].n).toBe(1);
  });

  it("refuses messages unless both follow each other; history stays readable after an unfollow", async () => {
    const a = await signup(ctx.app, ctx.sql);
    const b = await signup(ctx.app, ctx.sql);
    await follow(a, b); // one way only
    expect((await a.req("GET", `/users/${b.id}`)).body.viewerCanMessage).toBe(false);
    const r = await a.req("POST", `/messages/with/${b.id}`, { body: "Hello" });
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/both follow each other/);

    await follow(b, a);
    expect((await a.req("POST", `/messages/with/${b.id}`, { body: "Hello" })).status).toBe(201);
    await b.req("DELETE", `/follows/user/${a.id}`);
    const chat = (await a.req("GET", `/messages/with/${b.id}`)).body;
    expect(chat.canMessage).toBe(false);
    expect(chat.messages).toHaveLength(1);
    expect((await a.req("GET", "/messages")).body[0].canMessage).toBe(false);
    expect((await a.req("POST", `/messages/with/${b.id}`, { body: "Still there?" })).status).toBe(403);
    expect((await a.req("GET", "/messages/contacts")).body).toEqual([]);
  });

  it("hides the chat from both people after a block", async () => {
    const { a, b } = await mutual();
    await a.req("POST", `/messages/with/${b.id}`, { body: "Hello there" });
    await b.req("POST", "/blocks", { targetType: "user", targetId: a.id, kind: "block" });
    expect((await a.req("GET", "/messages")).body).toEqual([]);
    expect((await b.req("GET", "/messages")).body).toEqual([]);
    expect((await b.req("GET", `/messages/with/${a.id}`)).body.messages).toEqual([]);
    expect((await a.req("POST", `/messages/with/${b.id}`, { body: "Hi?" })).status).toBe(403);
  });

  it("blocks bad language, needs a verified email, refuses yourself and caps messages per hour", async () => {
    const { a, b } = await mutual();
    const bad = await a.req("POST", `/messages/with/${b.id}`, { body: "you are a f0cking idiot" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/offensive language/);
    expect((await a.req("POST", `/messages/with/${b.id}`, { body: "   " })).status).toBe(400);
    expect((await a.req("POST", `/messages/with/${b.id}`, { body: "x".repeat(2001) })).status).toBe(400);
    expect((await a.req("POST", `/messages/with/${a.id}`, { body: "me" })).status).toBe(400);

    await ctx.sql`UPDATE users SET email_verified_at = NULL WHERE id = ${a.id}`;
    expect((await a.req("POST", `/messages/with/${b.id}`, { body: "hi" })).status).toBe(403);
    await ctx.sql`UPDATE users SET email_verified_at = now() WHERE id = ${a.id}`;

    const first = await a.req("POST", `/messages/with/${b.id}`, { body: "message 1" });
    await ctx.sql`INSERT INTO messages (conversation_id, sender_id, body) SELECT conversation_id, sender_id, 'filler' FROM messages, generate_series(1, 59) WHERE id = ${first.body.id}`;
    const over = await a.req("POST", `/messages/with/${b.id}`, { body: "one more" });
    expect(over.status).toBe(429);
  });

  it("shows only the latest 50 and pages back with ?before=", async () => {
    const { a, b } = await mutual();
    const first = await a.req("POST", `/messages/with/${b.id}`, { body: "m0" });
    await ctx.sql`INSERT INTO messages (conversation_id, sender_id, body, created_at)
      SELECT conversation_id, sender_id, 'm' || i, now() + (i || ' seconds')::interval FROM messages, generate_series(1, 54) i WHERE id = ${first.body.id}`;
    const page1 = (await b.req("GET", `/messages/with/${a.id}`)).body;
    expect(page1.messages).toHaveLength(50);
    expect(page1.hasMore).toBe(true);
    expect(page1.messages.at(-1).body).toBe("m54");
    const page2 = (await b.req("GET", `/messages/with/${a.id}?before=${encodeURIComponent(page1.messages[0].createdAt)}`)).body;
    expect(page2.messages.map((m: any) => m.body)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
    expect(page2.hasMore).toBe(false);
  });

  it("lets the recipient report a message; a moderator can remove it", async () => {
    const { a, b } = await mutual();
    const m = (await a.req("POST", `/messages/with/${b.id}`, { body: "Send me money for a guaranteed job" })).body;
    expect((await a.req("POST", "/reports", { targetType: "message", targetId: m.id, reason: "spam" })).status).toBe(404); // not your own
    const outsider = await signup(ctx.app, ctx.sql);
    expect((await outsider.req("POST", "/reports", { targetType: "message", targetId: m.id, reason: "spam" })).status).toBe(404);
    const rep = await b.req("POST", "/reports", { targetType: "message", targetId: m.id, reason: "spam" });
    expect(rep.status).toBe(201);

    const mod = await signup(ctx.app, ctx.sql, { name: "Mod" });
    await ctx.sql`UPDATE users SET platform_role = 'moderator' WHERE id = ${mod.id}`;
    const queue = (await mod.req("GET", "/admin/reports")).body;
    const item = queue.find((r: any) => r.id === rep.body.id);
    expect(item.targetName).toMatch(/^Message from Asha: Send me money/);
    expect((await mod.req("POST", `/admin/reports/${rep.body.id}/resolve`, { outcome: "actioned", suspendTarget: true, note: "Scam" })).status).toBe(200);
    expect((await b.req("GET", `/messages/with/${a.id}`)).body.messages).toEqual([]);
  });

  it("keeps admin and moderator accounts out of messages", async () => {
    const { a } = await mutual();
    const admin = await signup(ctx.app, ctx.sql, { name: "Admin" });
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    expect((await admin.req("GET", "/messages")).status).toBe(403);
    expect((await admin.req("POST", `/messages/with/${a.id}`, { body: "hi" })).status).toBe(403);
    expect((await a.req("POST", `/messages/with/${admin.id}`, { body: "hi" })).status).toBe(404);
    expect((await admin.req("GET", "/me")).body.unreadMessages).toBe(0);
  });
});

describe("Privacy policy (21 Dec): deleting an account removes the messages it sent", () => {
  it("exports sent messages, then hides them from the other person after deletion", async () => {
    const { a, b } = await mutual("Leela", "Manu");
    await a.req("POST", `/messages/with/${b.id}`, { body: "Personal note from Leela." });
    await b.req("POST", `/messages/with/${a.id}`, { body: "Reply from Manu." });
    const exp = (await a.req("GET", "/me/export")).body;
    expect(exp.messagesSent.map((m: any) => m.body)).toEqual(["Personal note from Leela."]);
    expect(exp.messagesSent[0].to_user_id).toBe(b.id);
    expect(exp).toHaveProperty("courses");
    expect(exp).toHaveProperty("inviteLinks");
    expect((await a.req("DELETE", "/me")).status).toBe(200);
    const chat = (await b.req("GET", `/messages/with/${a.id}`)).body;
    expect(chat.messages.map((m: any) => m.body)).toEqual(["Reply from Manu."]);
  });
});
