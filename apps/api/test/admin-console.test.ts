import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setup, signup, type Client } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let admin: Client;
let mod: Client;
let member: Client;
beforeAll(async () => {
  ctx = await setup();
  admin = await signup(ctx.app, ctx.sql, { name: "Platform Admin" });
  await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
  mod = await signup(ctx.app, ctx.sql, { name: "Mod Person" });
  await ctx.sql`UPDATE users SET platform_role = 'moderator' WHERE id = ${mod.id}`;
  member = await signup(ctx.app, ctx.sql, { name: "Meera Member" });
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const topic = async () => (await ctx.sql`SELECT id FROM topics WHERE industry = 'it' AND active LIMIT 1`)[0].id as number;

describe("Admin accounts are console-only (17 Dec feedback)", () => {
  it("cannot post, follow, apply, save jobs, edit a profile or create a company", async () => {
    const t = await topic();
    for (const c of [admin, mod]) {
      const calls: [string, string, unknown?][] = [
        ["POST", "/posts", { type: "diary", body: "Hello from staff", topicId: t }],
        ["POST", "/follows", { targetType: "user", targetId: member.id }],
        ["PATCH", "/me/profile", { headline: "Admin" }],
        ["POST", "/companies", { name: "Staff Co", domain: "staffco.example", type: "company", industry: "it" }],
        ["PUT", "/me/saved-jobs/00000000-0000-0000-0000-000000000000"],
        ["POST", "/jobs/00000000-0000-0000-0000-000000000000/apply", {}],
        ["POST", "/reports", { targetType: "user", targetId: member.id, reason: "spam" }],
      ];
      for (const [m, url, body] of calls) {
        const r = await c.req(m, url, body);
        expect(r.status, `${m} ${url}`).toBe(403);
        expect(r.body.error.code).toBe("staff_account");
      }
      for (const url of ["/feed/following", "/me/suggestions", "/me/applications"]) expect((await c.req("GET", url)).status, url).toBe(403);
    }
  });

  it("can still sign in, read the app, use the console and manage notifications", async () => {
    expect((await admin.req("GET", "/me")).status).toBe(200);
    expect((await admin.req("GET", "/jobs")).status).toBe(200);
    expect((await admin.req("GET", "/admin/reports")).status).toBe(200);
    expect((await admin.req("POST", "/notifications/read-all")).status).toBe(200);
    expect((await admin.req("POST", "/admin/taxonomy/skills", { name: "Console skill", industry: "it" })).status).toBe(201);
  });

  it("has no public profile, and is not found in search, suggestions or follows", async () => {
    expect((await member.req("GET", `/users/${admin.id}`)).status).toBe(404);
    expect((await member.req("GET", `/users/${mod.id}`)).status).toBe(404);
    expect((await member.req("POST", "/follows", { targetType: "user", targetId: admin.id })).status).toBe(404);
    const found = (await member.req("GET", "/search?type=people&q=Platform")).body.items ?? [];
    expect(found.find((x: any) => x.id === admin.id)).toBeUndefined();
    const sug = (await member.req("GET", "/me/suggestions")).body.people;
    expect(sug.find((x: any) => x.id === admin.id || x.user_id === admin.id)).toBeUndefined();
  });

  it("a member who became staff disappears from everything they did as a member (26 Dec)", async () => {
    const t = await topic();
    const exMember = await signup(ctx.app, ctx.sql, { name: "Soon Admin" });
    const pal = await signup(ctx.app, ctx.sql, { name: "Pal Person" });
    for (const [a, b] of [[exMember, pal], [pal, exMember]]) await a.req("POST", "/follows", { targetType: "user", targetId: b.id });
    const post = (await exMember.req("POST", "/posts", { type: "diary", body: "My post before the console", topicId: t })).body.id;
    const palPost = (await pal.req("POST", "/posts", { type: "diary", body: "Hello from a friend of the admin", topicId: t, taggedUserIds: [exMember.id] })).body.id;
    expect((await exMember.req("POST", `/posts/${palPost}/comments`, { body: "Nice one" })).status).toBe(201);
    const seen = async () => ({
      followers: (await pal.req("GET", `/follows/user/${pal.id}/followers`)).body.length,
      following: (await pal.req("GET", `/users/${pal.id}/following`)).body.length,
      counts: await pal.req("GET", `/users/${pal.id}`).then((r) => [r.body.followers, r.body.following]),
      feed: (await pal.req("GET", "/feed/following")).body.items.filter((x: any) => x.post?.id === post).length,
      post: (await pal.req("GET", `/posts/${post}`)).status,
      comments: (await pal.req("GET", `/posts/${palPost}/comments`)).body.length,
      tagged: (await pal.req("GET", `/posts/${palPost}`)).body.tagged.length,
      taggable: (await pal.req("GET", "/me/taggable")).body.people.length,
      suggested: (await pal.req("GET", "/search?type=people")).body.items.length,
    });
    expect(await seen()).toEqual({ followers: 1, following: 1, counts: [1, 1], feed: 1, post: 200, comments: 1, tagged: 1, taggable: 1, suggested: 1 });
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${exMember.id}`;
    expect(await seen()).toEqual({ followers: 0, following: 0, counts: [0, 0], feed: 0, post: 404, comments: 0, tagged: 0, taggable: 0, suggested: 0 });
    // Leave the totals below as they were.
    await ctx.sql`DELETE FROM users WHERE id IN (${exMember.id}, ${pal.id})`;
  });

  it("members are not affected", async () => {
    const r = await member.req("POST", "/posts", { type: "diary", body: "Shipped a release today", topicId: await topic() });
    expect(r.status).toBe(201);
  });
});

describe("Admin console overview", () => {
  it("shows platform totals to staff only, without counting staff as members", async () => {
    expect((await member.req("GET", "/admin/stats")).status).toBe(403);
    const r = await mod.req("GET", "/admin/stats");
    expect(r.status).toBe(200);
    expect(r.body.people.total).toBe(1);
    expect(r.body.staff).toMatchObject({ admins: 1, moderators: 1 });
    expect(r.body.posts.total).toBe(1);
    expect(r.body.posts.byType.diary).toBe(1);
    expect(r.body.posts.today).toBe(1);
    expect(r.body.daily).toHaveLength(14);
    expect(r.body.daily.at(-1)).toMatchObject({ signups: 1, posts: 1 });
    for (const k of ["companies", "jobs", "applications", "courses", "moderation", "employment", "comments"]) expect(r.body[k], k).toBeTruthy();
  });
});
