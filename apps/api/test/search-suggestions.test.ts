import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ids, setup, signup, verifiedCompany, type Client } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("People search with nothing typed (26 Dec)", () => {
  it("suggests only current colleagues and people you follow, and still finds anyone by name or role", async () => {
    const { app, sql } = ctx;
    const { companyId } = await verifiedCompany(app, sql, "orga.example");
    const { companyId: other } = await verifiedCompany(app, sql, "orgb.example");
    const mk = (name: string) => signup(app, sql, { name });
    const job = async (c: Client, cid: string, over = {}) =>
      expect((await c.req("POST", "/me/employment", { companyId: cid, title: "Engineer", employmentType: "full_time", startDate: "2023-01-01", isCurrent: true, ...over })).status).toBe(201);
    const outside = async (c: Client, companyName: string) =>
      sql`INSERT INTO outside_employment (user_id, company_name, title, employment_type, start_date, is_current) VALUES (${c.id}, ${companyName}, 'Engineer', 'full_time', '2023-01-01', true)`;
    const me = await mk("Me Myself");
    const colleague = await mk("Cara Colleague");
    const past = await mk("Peter Past");
    const followed = await mk("Fay Followed");
    const follower = await mk("Fred Follower");
    const elsewhere = await mk("Ed Elsewhere");
    const byName = await mk("Nia Namesake");
    const stranger = await mk("Sam Stranger");
    await job(me, companyId);
    await job(colleague, companyId);
    await job(past, companyId, { isCurrent: false, endDate: "2024-01-01" });
    await job(elsewhere, other);
    await outside(byName, " orga ");
    await outside(stranger, "Somewhere else");
    await me.req("POST", "/follows", { targetType: "user", targetId: followed.id });
    await follower.req("POST", "/follows", { targetType: "user", targetId: me.id });

    const r = (await me.req("GET", "/search?type=people")).body;
    expect(r.suggested).toBe(true);
    expect(r.items.map((x: any) => x.name).sort()).toEqual(["Cara Colleague", "Fay Followed", "Nia Namesake", "Owner of orga.example"]);
    expect(r.items.find((x: any) => x.id === colleague.id)).toMatchObject({ colleague: true, following: false });
    expect(r.items.at(-1)).toMatchObject({ id: followed.id, colleague: false, following: true });

    const typed = (await me.req("GET", "/search?type=people&q=Stranger")).body;
    expect(typed.suggested).toBe(false);
    expect(typed.items.map((x: any) => x.id)).toEqual([stranger.id]);
    const { role } = await ids(sql);
    await sql`UPDATE employee_profiles SET primary_role_id = ${role} WHERE user_id = ${stranger.id}`;
    expect((await me.req("GET", `/search?type=people&roleId=${role}`)).body.items.map((x: any) => x.id)).toEqual([stranger.id]);

    // Blocking removes a suggestion; companies are still listed.
    await me.req("POST", "/blocks", { targetType: "user", targetId: colleague.id, kind: "block" });
    expect((await me.req("GET", "/search?type=people")).body.items.map((x: any) => x.id)).not.toContain(colleague.id);
    expect((await me.req("GET", "/search?type=companies")).body.items.length).toBe(2);
  });

  it("lists nobody for a new member or a visitor who is not signed in", async () => {
    const fresh = await signup(ctx.app, ctx.sql, { name: "New Person" });
    expect((await fresh.req("GET", "/search?type=people")).body).toMatchObject({ total: 0, suggested: true, items: [] });
    const anon = await ctx.app.inject({ method: "GET", url: "/search?type=people" });
    expect(anon.json()).toMatchObject({ total: 0, suggested: true, items: [] });
    expect((await ctx.app.inject({ method: "GET", url: "/search?type=people&q=New" })).json().items).toHaveLength(1);
  });

  it("never finds the Cohort Admin member account, which stays active (27 Dec)", async () => {
    const { app, sql } = ctx;
    const admin = await signup(app, sql, { name: "Cohort Admin" });
    const other = await signup(app, sql, { name: "Cohort Administrator Fan" });
    const me = await signup(app, sql, { name: "Curious Member" });
    await me.req("POST", "/follows", { targetType: "user", targetId: admin.id });
    expect((await me.req("GET", "/search?type=people&q=cohort%20admin")).body.items.map((x: any) => x.id)).toEqual([other.id]);
    expect((await me.req("GET", "/search?type=people")).body.items).toHaveLength(0);
    expect((await app.inject({ method: "GET", url: "/search?type=people&q=cohort%20admin" })).json().items.map((x: any) => x.id)).toEqual([other.id]);
    expect((await admin.req("GET", "/me")).status).toBe(200);
    expect((await me.req("GET", `/users/${admin.id}`)).status).toBe(200);
  });
});
