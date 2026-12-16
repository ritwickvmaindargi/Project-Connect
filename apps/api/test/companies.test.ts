import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ids, lastEmail, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("company profiles and verification (COM)", () => {
  it("verifies the domain with a work-email code and verifies the Owner's own entry", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "alpha.test");
    const c = await owner.req("GET", `/companies/${companyId}`);
    expect(c.body.verified).toBe(true);
    expect(c.body.viewerRole).toBe("owner");
    const me = await owner.req("GET", "/me");
    expect(me.body.profile.currentJob.status).toBe("verified");
    expect(me.body.profile.currentJob.verifiedVia).toBe("work_email");
  });

  it("rejects a work email on another domain and a wrong code", async () => {
    const owner = await signup(ctx.app, ctx.sql);
    const c = await owner.req("POST", "/companies", { name: "Beta", type: "company", industry: "it", sizeBand: "1-10", website: "https://beta.test", domain: "beta.test", yourTitle: "CEO", yourStartDate: "2024-01-01" });
    expect((await owner.req("POST", `/companies/${c.body.id}/work-email/start`, { workEmail: "me@gmail.com" })).status).toBe(400);
    await owner.req("POST", `/companies/${c.body.id}/work-email/start`, { workEmail: "me@beta.test" });
    const real = (await lastEmail(ctx.sql, "me@beta.test"))!.body.match(/\d{6}/)![0];
    const wrong = real === "000000" ? "111111" : "000000";
    expect((await owner.req("POST", `/companies/${c.body.id}/work-email/confirm`, { code: wrong })).status).toBe(400);
    expect((await owner.req("GET", `/companies/${c.body.id}`)).body.verified).toBe(false);
  });

  it("allows one profile per domain (COM-04)", async () => {
    await verifiedCompany(ctx.app, ctx.sql, "gamma.test");
    const u = await signup(ctx.app, ctx.sql);
    const r = await u.req("POST", "/companies", { name: "Gamma 2", type: "company", industry: "it", sizeBand: "1-10", website: "https://gamma.test", domain: "GAMMA.test", yourTitle: "Dev", yourStartDate: "2024-01-01" });
    expect(r.status).toBe(409);
    expect(r.body.error.details.existingCompanyId).toBeTruthy();
  });

  it("lets an unverified company edit its profile but not publish jobs (COM-03)", async () => {
    const { role, loc } = await ids(ctx.sql);
    const owner = await signup(ctx.app, ctx.sql);
    const c = await owner.req("POST", "/companies", { name: "Delta", type: "company", industry: "it", sizeBand: "1-10", website: "https://delta.test", domain: "delta.test", yourTitle: "CEO", yourStartDate: "2024-01-01" });
    expect((await owner.req("PATCH", `/companies/${c.body.id}`, { about: "We are Delta" })).status).toBe(200);
    const j = await owner.req("POST", `/companies/${c.body.id}/jobs`, validJob(role, loc));
    expect(j.status).toBe(201);
    const p = await owner.req("POST", `/jobs/${j.body.id}/publish`);
    expect(p.status).toBe(403);
  });

  it("sends agencies to manual review after domain verification (A3)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "staffco.test", "agency");
    expect((await owner.req("GET", `/companies/${companyId}`)).body.verificationStatus).toBe("under_review");
    const admin = await signup(ctx.app, ctx.sql);
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    const q = await admin.req("GET", "/admin/agencies");
    expect(q.body.map((a: any) => a.id)).toContain(companyId);
    expect((await owner.req("GET", "/admin/agencies")).status).toBe(403);
    await admin.req("POST", `/admin/companies/${companyId}/review`, { approve: true });
    expect((await owner.req("GET", `/companies/${companyId}`)).body.verified).toBe(true);
  });

  it("requires agencies to label jobs Direct or On behalf of a client (COM-07)", async () => {
    const { role, loc } = await ids(ctx.sql);
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "agency2.test", "agency");
    await ctx.sql`UPDATE companies SET verification_status = 'verified' WHERE id = ${companyId}`;
    const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(role, loc));
    const p = await owner.req("POST", `/jobs/${j.body.id}/publish`);
    expect(p.status).toBe(422);
    expect(p.body.error.details.map((d: any) => d.field)).toContain("hiringType");
    await owner.req("PATCH", `/jobs/${j.body.id}`, { hiringType: "on_behalf_of_client", clientName: "Initech" });
    expect((await owner.req("POST", `/jobs/${j.body.id}/publish`)).status).toBe(200);
    expect((await owner.req("GET", `/jobs/${j.body.id}`)).body.hiringType).toBe("on_behalf_of_client");
  });

  it("only grants roles to verified employees with a work email, and keeps an Owner (company authority, COM-05)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "epsilon.test");
    const outsider = await signup(ctx.app, ctx.sql);
    const r = await owner.req("PUT", `/companies/${companyId}/members`, { userId: outsider.id, role: "recruiter" });
    expect(r.status).toBe(422);
    // A verified entry alone is not enough without a work email.
    const e = await outsider.req("POST", "/me/employment", { companyId, title: "Recruiter", employmentType: "full_time", startDate: "2024-02-01", isCurrent: true });
    await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" });
    expect((await owner.req("PUT", `/companies/${companyId}/members`, { userId: outsider.id, role: "recruiter" })).body.error.details.workEmail).toBe(false);
    await outsider.req("POST", `/companies/${companyId}/work-email/start`, { workEmail: "rec@epsilon.test" });
    const code = (await lastEmail(ctx.sql, "rec@epsilon.test"))!.body.match(/\d{6}/)![0];
    await outsider.req("POST", `/companies/${companyId}/work-email/confirm`, { code });
    expect((await owner.req("PUT", `/companies/${companyId}/members`, { userId: outsider.id, role: "recruiter" })).status).toBe(200);
    // The only Owner cannot leave; after transferring ownership they can.
    expect((await owner.req("DELETE", `/companies/${companyId}/members/${owner.id}`)).status).toBe(409);
    expect((await owner.req("POST", `/companies/${companyId}/transfer-ownership`, { userId: outsider.id })).status).toBe(200);
    expect((await owner.req("DELETE", `/companies/${companyId}/members/${owner.id}`)).status).toBe(200);
  });
});
