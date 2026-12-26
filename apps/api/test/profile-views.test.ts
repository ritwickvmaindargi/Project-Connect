import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepProfileViews } from "../src/sweeps.js";
import { setup, signup, type Client } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const person = async (name: string, show?: boolean) => {
  const c = await signup(ctx.app, ctx.sql, { name });
  if (show !== undefined) await c.req("PUT", "/me/profile-views", { showMyVisits: show });
  return c;
};
const visit = (from: Client, to: Client) => from.req("POST", `/users/${to.id}/view`);
const views = async (c: Client) => (await c.req("GET", "/me/profile-views")).body;
const names = async (c: Client) => (await views(c)).viewers.map((v: any) => v.name);

describe("who viewed your profile", () => {
  it("lists each visitor once, latest first, and leaves out your own visits", async () => {
    const me = await person("Me", true), a = await person("Asha", true), b = await person("Bala", true);
    await visit(a, me); await visit(b, me); await visit(a, me); await visit(me, me);
    expect(await names(me)).toEqual(["Asha", "Bala"]);
    expect((await views(me)).total).toBe(2);
  });

  it("records nothing until the visitor has been told and has chosen", async () => {
    const me = await person("Me", true), a = await person("Undecided");
    expect((await visit(a, me)).body).toEqual({ showMyVisits: null });
    expect(await ctx.sql`SELECT 1 FROM profile_views WHERE viewer_user_id = ${a.id}`).toHaveLength(0);
    await a.req("PUT", "/me/profile-views", { showMyVisits: true });
    expect((await visit(a, me)).body).toEqual({ showMyVisits: true });
    expect(await names(me)).toEqual(["Undecided"]);
  });

  it("hiding visits deletes past ones, records no new ones, and shows only the number of my own viewers", async () => {
    const me = await person("Me", true), a = await person("Asha", true);
    await visit(a, me); await visit(me, a);
    await a.req("PUT", "/me/profile-views", { showMyVisits: false });
    await visit(a, me);
    expect((await views(me)).total).toBe(0);
    expect(await views(a)).toMatchObject({ showMyVisits: false, total: 1, viewers: [] });
  });

  it("leaves out blocked people in both directions and suspended accounts", async () => {
    const me = await person("Me", true), a = await person("Asha", true), b = await person("Bala", true), c = await person("Chitra", true);
    for (const x of [a, b, c]) await visit(x, me);
    await me.req("POST", "/blocks", { targetType: "user", targetId: a.id, kind: "block" });
    await b.req("POST", "/blocks", { targetType: "user", targetId: me.id, kind: "block" });
    expect(await names(me)).toEqual(["Chitra"]);
    await ctx.sql`UPDATE users SET status = 'suspended' WHERE id = ${c.id}`;
    expect((await views(me)).total).toBe(0);
    const d = await person("Dev", true);
    await me.req("POST", "/blocks", { targetType: "user", targetId: d.id, kind: "block" });
    await visit(d, me);
    expect(await ctx.sql`SELECT 1 FROM profile_views WHERE viewer_user_id = ${d.id}`).toHaveLength(0);
  });

  it("admins leave no visits, cannot be viewed, and have no viewers page; signed-out visitors are not recorded", async () => {
    const me = await person("Me", true), admin = await person("Admin", true);
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    expect((await visit(admin, me)).status).toBe(403);
    expect((await visit(me, admin)).status).toBe(404);
    expect((await admin.req("GET", "/me/profile-views")).status).toBe(403);
    expect((await ctx.app.inject({ method: "POST", url: `/users/${me.id}/view` })).statusCode).toBe(401);
  });

  it("stops showing visits after 90 days, and the sweep deletes them", async () => {
    const me = await person("Me", true), a = await person("Asha", true), b = await person("Bala", true);
    await visit(a, me); await visit(b, me);
    await ctx.sql`UPDATE profile_views SET viewed_at = now() - interval '91 days' WHERE viewer_user_id = ${a.id}`;
    expect(await names(me)).toEqual(["Bala"]);
    expect(await sweepProfileViews(ctx.sql)).toBe(1);
  });

  it("is in the data download, and goes when the account is deleted", async () => {
    const me = await person("Me", true), a = await person("Asha", true);
    await visit(a, me); await visit(me, a);
    const data = (await me.req("GET", "/me/export")).body;
    expect(data.profileVisitsMade).toMatchObject([{ profile_user_id: a.id }]);
    expect(data.profileVisitsReceived).toMatchObject([{ viewer_user_id: a.id }]);
    await me.req("PUT", "/me/profile-views", { showMyVisits: false });
    expect((await me.req("GET", "/me/export")).body.profileVisitsReceived).toMatchObject([{ viewer_user_id: null }]);
    await a.req("DELETE", "/me");
    expect(await ctx.sql`SELECT 1 FROM profile_views WHERE ${a.id} IN (viewer_user_id, viewed_user_id)`).toHaveLength(0);
  });
});
