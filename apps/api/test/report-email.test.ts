import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "@connect/shared";
import { config } from "../src/config.js";
import { setup, signup } from "./helpers.js";

const INBOX = "reviewer@example.com";
let ctx: Awaited<ReturnType<typeof setup>>;
let topicId: number;
beforeAll(async () => {
  ctx = await setup();
  topicId = (await ctx.sql`SELECT id FROM topics WHERE name = 'Engineering'`)[0].id;
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });
const original = config.reportsEmail;
afterEach(() => { config.reportsEmail = original; });

const inbox = () => ctx.sql<{ subject: string; body: string }[]>`SELECT subject, body FROM dev_outbox WHERE to_email = ${config.reportsEmail} ORDER BY id`;
const clear = async () => { config.reportsEmail = INBOX; await ctx.sql`DELETE FROM dev_outbox WHERE to_email = ${INBOX}`; };

describe("Reports are emailed for review (RE1-RE4)", () => {
  it("go to Ritwick's address unless REPORTS_EMAIL says otherwise", () => {
    expect(original).toBe(process.env.REPORTS_EMAIL ?? "thatritwick@gmail.com");
  });

  it("send one email per reported post, and again only after the first report is resolved", async () => {
    await clear();
    const author = await signup(ctx.app, ctx.sql, { name: "Asha Author" });
    const [r1, r2, r3] = [await signup(ctx.app, ctx.sql, { name: "Ravi Reader" }), await signup(ctx.app, ctx.sql), await signup(ctx.app, ctx.sql)];
    const p = (await author.req("POST", "/posts", { body: "Pay me for a guaranteed offer", topicId })).body;
    const rep = await r1.req("POST", "/reports", { targetType: "post", targetId: p.id, reason: "spam", details: "Asks for money" });
    expect(rep.status).toBe(201);
    let mails = await inbox();
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe("Reported post: spam");
    for (const part of ["Ravi Reader reported a post by Asha Author", "> Asks for money", "> Pay me for a guaranteed offer", `${config.webOrigin}/posts/${p.id}`, `${config.webOrigin}/admin?tab=reports`]) expect(mails[0].body).toContain(part);

    expect((await r2.req("POST", "/reports", { targetType: "post", targetId: p.id, reason: "fake" })).status).toBe(201);
    expect(await inbox()).toHaveLength(1);

    await ctx.sql`UPDATE reports SET status = 'dismissed' WHERE target_id = ${p.id}`;
    await r3.req("POST", "/reports", { targetType: "post", targetId: p.id, reason: "harassment" });
    mails = await inbox();
    expect(mails.map((m) => m.subject)).toEqual(["Reported post: spam", "Reported post: harassment"]);
  });

  it("cover comments and profiles, and link to the right page", async () => {
    await clear();
    const author = await signup(ctx.app, ctx.sql, { name: "Meera" });
    const reader = await signup(ctx.app, ctx.sql);
    const p = (await author.req("POST", "/posts", { body: "A normal diary", topicId })).body;
    const c = (await author.req("POST", `/posts/${p.id}/comments`, { body: "A comment to report" })).body;
    expect((await reader.req("POST", "/reports", { targetType: "comment", targetId: c.id, reason: "harassment" })).status).toBe(201);
    expect((await reader.req("POST", "/reports", { targetType: "user", targetId: author.id, reason: "fake" })).status).toBe(201);
    const [comment, profile] = await inbox();
    expect(comment.subject).toBe("Reported comment: harassment");
    expect(comment.body).toContain("> A comment to report");
    expect(comment.body).toContain(`/posts/${p.id}`);
    expect(profile.subject).toBe("Reported profile: fake");
    expect(profile.body).toContain(`/people/${author.id}`);
  });

  it("leave the text of a private message out", async () => {
    await clear();
    const a = await signup(ctx.app, ctx.sql, { name: "Sender" });
    const b = await signup(ctx.app, ctx.sql);
    await a.req("POST", "/follows", { targetType: "user", targetId: b.id });
    await b.req("POST", "/follows", { targetType: "user", targetId: a.id });
    const m = await a.req("POST", `/messages/with/${b.id}`, { body: "Very private words" });
    expect(m.status).toBeLessThan(300);
    expect((await b.req("POST", "/reports", { targetType: "message", targetId: m.body.id, reason: "harassment" })).status).toBe(201);
    const [mail] = await inbox();
    expect(mail.body).toContain("reported a message by Sender");
    expect(mail.body).not.toContain("Very private words");
  });

  it("send one email when enough readers flag a post as off-topic", async () => {
    await clear();
    const author = await signup(ctx.app, ctx.sql);
    const p = (await author.req("POST", "/posts", { body: "My holiday photos", topicId })).body;
    for (let i = 0; i <= LIMITS.offTopicFlagThreshold; i++) {
      expect((await (await signup(ctx.app, ctx.sql)).req("PUT", `/posts/${p.id}/off-topic`)).status).toBe(200);
      expect(await inbox()).toHaveLength(i + 1 >= LIMITS.offTopicFlagThreshold ? 1 : 0);
    }
    expect((await inbox())[0].body).toContain("is not about Engineering");
  });

  it("are switched off by an empty address, and the report is still saved", async () => {
    await clear();
    const [author, reader] = [await signup(ctx.app, ctx.sql), await signup(ctx.app, ctx.sql)];
    const p = (await author.req("POST", "/posts", { body: "Another diary", topicId })).body;
    config.reportsEmail = "";
    const before = (await ctx.sql`SELECT count(*)::int AS n FROM dev_outbox`)[0].n;
    expect((await reader.req("POST", "/reports", { targetType: "post", targetId: p.id, reason: "spam" })).status).toBe(201);
    expect((await ctx.sql`SELECT count(*)::int AS n FROM dev_outbox`)[0].n).toBe(before);
  });
});
