import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, ids, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => { ctx = await setup(); T = await ids(ctx.sql); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

// Ritwick, 21 Dec 2026: Cohort is 18+ only. Accounts that joined while sign-up was 16+ (`under18`) confirm 18 once before job actions.
describe("18 or over to apply for jobs (21 Dec)", () => {
  it("stops an account from the 16+ sign-up days applying until they confirm they are 18 or over", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "agecheck.test");
    const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc));
    expect((await owner.req("POST", `/jobs/${j.body.id}/publish`)).status).toBe(200);

    const teen = await signup(ctx.app, ctx.sql, { name: "Tara Teen", under18: true });
    await readyProfile(teen, T.role, true);
    expect((await teen.req("GET", "/me")).body.account.adultConfirmed).toBe(false);

    const blocked = await teen.req("POST", `/jobs/${j.body.id}/apply`, { note: null });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("age_18_required");
    expect(blocked.body.error.message).toMatch(/18/);

    expect((await teen.req("POST", "/me/confirm-age-18", { confirmAge18: false })).status).toBe(400);
    expect((await teen.req("POST", "/me/confirm-age-18", { confirmAge18: true })).status).toBe(200);
    expect((await teen.req("GET", "/me")).body.account.adultConfirmed).toBe(true);
    const [c] = await ctx.sql`SELECT kind FROM consents WHERE user_id = ${teen.id} AND kind = 'age18'`;
    expect(c).toBeTruthy();
    expect((await teen.req("POST", `/jobs/${j.body.id}/apply`, { note: null })).status).toBe(201);
  });

  it("applies to jobs listed by the platform (apply on the employer's site) too", async () => {
    const admin = await signup(ctx.app, ctx.sql, { name: "Age Admin" });
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    const { hiringType, ...job } = validJob(T.role, T.loc, { title: "Listed Role" }) as any;
    const d = await admin.req("POST", "/admin/platform-jobs", { ...job, employerName: "Example Ltd", applyUrl: "https://jobs.example.com/1" });
    expect((await admin.req("POST", `/admin/platform-jobs/${d.body.id}/publish`)).status).toBe(200);

    const teen = await signup(ctx.app, ctx.sql, { under18: true });
    const r = await teen.req("POST", `/jobs/${d.body.id}/apply-click`);
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("age_18_required");
    await teen.req("POST", "/me/confirm-age-18", { confirmAge18: true });
    expect((await teen.req("POST", `/jobs/${d.body.id}/apply-click`)).body.applyUrl).toBe("https://jobs.example.com/1");
  });

  it("needs 18 or over to turn on Open to work, and Find candidates only shows people who confirmed it", async () => {
    const teen = await signup(ctx.app, ctx.sql, { name: "Young Seeker", under18: true });
    await teen.req("PATCH", "/me/profile", { headline: "Learner", primaryRoleId: T.role });
    const on = { openToWork: true, roleIds: [T.role], locationIds: [T.loc] };
    expect((await teen.req("PUT", "/me/open-to-work", on)).body.error.code).toBe("age_18_required");
    expect((await teen.req("PUT", "/me/open-to-work", { ...on, openToWork: false })).status).toBe(200);

    // Someone left Open to work on before the rule (no confirmation): hidden from search and cannot be invited.
    await ctx.sql`UPDATE employee_profiles SET open_to_work = true, otw_location_ids = ${[T.loc]} WHERE user_id = ${teen.id}`;
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "agefind.test");
    const recruiter = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, owner, companyId, "agefind.test", recruiter, "recruiter");
    const s = await recruiter.req("GET", `/talent/candidates?companyId=${companyId}&locationId=${T.loc}`);
    expect(s.status).toBe(200);
    expect(s.body.items.map((i: any) => i.name)).not.toContain("Young Seeker");
    const inv = await recruiter.req("POST", "/talent/invites", { companyId, candidateId: teen.id, message: "Hi! We liked your profile and would love to talk about a role with our team." });
    expect(inv.status).toBe(403);

    // Once they confirm, they can turn it on and recruiters find them.
    await teen.req("POST", "/me/confirm-age-18", { confirmAge18: true });
    expect((await teen.req("PUT", "/me/open-to-work", on)).status).toBe(200);
    const s2 = await recruiter.req("GET", `/talent/candidates?companyId=${companyId}&locationId=${T.loc}`);
    expect(s2.body.items.map((i: any) => i.name)).toContain("Young Seeker");
  });
});
