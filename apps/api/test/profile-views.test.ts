import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepProfileViews } from "../src/sweeps.js";
import { setup, signup, type Client } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

// People are told when they join; the clock is moved past the few seconds in which nothing is recorded yet.
const person = async (name: string) => {
  const c = await signup(ctx.app, ctx.sql, { name });
  await ctx.sql`UPDATE users SET profile_views_told_at = now() - interval '1 minute' WHERE id = ${c.id}`;
  return c;
};
const visit = (from: Client, to: Client) => from.req("POST", `/users/${to.id}/view`);
const views = async (c: Client) => (await c.req("GET", "/me/profile-views")).body;
const names = async (c: Client) => (await views(c)).viewers.map((v: any) => v.name);

describe("who viewed your profile", () => {
  it("lists each visitor once, latest first, and leaves out your own visits", async () => {
    const me = await person("Me"), a = await person("Asha"), b = await person("Bala");
    await visit(a, me); await visit(b, me); await visit(a, me); await visit(me, me);
    expect(await names(me)).toEqual(["Asha", "Bala"]);
    expect((await views(me)).total).toBe(2);
  });

  it("records nothing for earlier members until they have been told, then records without asking", async () => {
    const me = await person("Me"), a = await person("Earlier");
    await ctx.sql`UPDATE users SET profile_views_told_at = NULL WHERE id = ${a.id}`;
    expect((await a.req("GET", "/me")).body.profileViewsNotice).toBe(true);
    await visit(a, me);
    await a.req("POST", "/me/profile-views/notice-shown");
    expect((await a.req("GET", "/me")).body.profileViewsNotice).toBe(false);
    await visit(a, me); // still the page where the notice first appeared
    expect((await views(me)).total).toBe(0);
    await ctx.sql`UPDATE users SET profile_views_told_at = now() - interval '1 minute' WHERE id = ${a.id}`;
    await visit(a, me);
    expect(await names(me)).toEqual(["Earlier"]);
  });

  it("new members are told by the privacy policy they accept, so they see no notice", async () => {
    const c = await signup(ctx.app, ctx.sql);
    expect((await c.req("GET", "/me")).body.profileViewsNotice).toBe(false);
  });

  it("leaves out blocked people in both directions and suspended accounts", async () => {
    const me = await person("Me"), a = await person("Asha"), b = await person("Bala"), c = await person("Chitra");
    for (const x of [a, b, c]) await visit(x, me);
    await me.req("POST", "/blocks", { targetType: "user", targetId: a.id, kind: "block" });
    await b.req("POST", "/blocks", { targetType: "user", targetId: me.id, kind: "block" });
    expect(await names(me)).toEqual(["Chitra"]);
    await ctx.sql`UPDATE users SET status = 'suspended' WHERE id = ${c.id}`;
    expect((await views(me)).total).toBe(0);
    const d = await person("Dev");
    await me.req("POST", "/blocks", { targetType: "user", targetId: d.id, kind: "block" });
    await visit(d, me);
    expect(await ctx.sql`SELECT 1 FROM profile_views WHERE viewer_user_id = ${d.id}`).toHaveLength(0);
  });

  it("admins leave no visits, cannot be viewed, and have no viewers page; signed-out visitors are not recorded", async () => {
    const me = await person("Me"), admin = await person("Admin");
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    expect((await visit(admin, me)).status).toBe(403);
    expect((await visit(me, admin)).status).toBe(404);
    expect((await admin.req("GET", "/me/profile-views")).status).toBe(403);
    expect((await ctx.app.inject({ method: "POST", url: `/users/${me.id}/view` })).statusCode).toBe(401);
  });

  it("stops showing visits after 90 days, and the sweep deletes them", async () => {
    const me = await person("Me"), a = await person("Asha"), b = await person("Bala");
    await visit(a, me); await visit(b, me);
    await ctx.sql`UPDATE profile_views SET viewed_at = now() - interval '91 days' WHERE viewer_user_id = ${a.id}`;
    expect(await names(me)).toEqual(["Bala"]);
    expect(await sweepProfileViews(ctx.sql)).toBe(1);
  });

  it("is in the data download, and goes when the account is deleted", async () => {
    const me = await person("Me"), a = await person("Asha");
    await visit(a, me); await visit(me, a);
    const data = (await me.req("GET", "/me/export")).body;
    expect(data.profileVisitsMade).toMatchObject([{ profile_user_id: a.id }]);
    expect(data.profileVisitsReceived).toMatchObject([{ viewer_user_id: a.id }]);
    await a.req("DELETE", "/me");
    expect(await ctx.sql`SELECT 1 FROM profile_views WHERE ${a.id} IN (viewer_user_id, viewed_user_id)`).toHaveLength(0);
  });
});
