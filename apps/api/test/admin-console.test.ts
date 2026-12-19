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
