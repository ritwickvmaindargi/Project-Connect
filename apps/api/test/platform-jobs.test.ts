import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepJobs } from "../src/sweeps.js";
import { ids, setup, signup, validJob, verifiedCompany, type Client } from "./helpers.js";

const DAY = 86_400_000;
let ctx: Awaited<ReturnType<typeof setup>>;
let admin: Client;
let mod: Client;
let member: Client;
let I: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => {
  ctx = await setup();
  I = await ids(ctx.sql);
  admin = await signup(ctx.app, ctx.sql, { name: "Platform Admin" });
  await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
  mod = await signup(ctx.app, ctx.sql, { name: "Mod Person" });
  await ctx.sql`UPDATE users SET platform_role = 'moderator' WHERE id = ${mod.id}`;
  member = await signup(ctx.app, ctx.sql, { name: "Meera Member" });
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const anon = async (url: string) => {
  const r = await ctx.app.inject({ method: "GET", url });
  return { status: r.statusCode, body: JSON.parse(r.body) };
};
const listed = (over: Record<string, unknown> = {}) => {
  const { hiringType, ...j } = validJob(I.role, I.loc, { title: "Platform Engineer", ...over }) as any;
  return { ...j, employerName: "Infosys", applyUrl: "https://careers.infosys.example/jobs/123" };
};

describe("Jobs listed by the platform (20 Dec)", () => {
  it("only platform admins can list jobs; moderators and members cannot", async () => {
    expect((await mod.req("POST", "/admin/platform-jobs", listed())).status).toBe(403);
    expect((await member.req("POST", "/admin/platform-jobs", listed())).status).toBe(403);
    expect((await mod.req("GET", "/admin/platform-jobs")).status).toBe(403);
    const r = await admin.req("POST", "/admin/platform-jobs", listed());
    expect(r.status).toBe(201);
  });

  it("needs an https apply link and an employer name", async () => {
    expect((await admin.req("POST", "/admin/platform-jobs", { ...listed(), applyUrl: "http://x.example" })).status).toBe(400);
    expect((await admin.req("POST", "/admin/platform-jobs", { ...listed(), employerName: "" })).status).toBe(400);
  });

  it("publishes without salary or visa fields, but not with half a salary range", async () => {
    const d = await admin.req("POST", "/admin/platform-jobs", listed({ title: "No Pay Listed", salaryMin: null, salaryMax: null, visaSponsorship: null, hiringForeigners: null }));
    expect(d.status).toBe(201);
    expect((await admin.req("POST", `/admin/platform-jobs/${d.body.id}/publish`)).status).toBe(200);
    const half = await admin.req("POST", "/admin/platform-jobs", listed({ title: "Half Pay", salaryMin: 100000, salaryMax: null }));
    const p = await admin.req("POST", `/admin/platform-jobs/${half.body.id}/publish`);
    expect(p.status).toBe(422);
  });

  it("shows as Listed by the platform in search, with basics for visitors and the apply link for members", async () => {
    const d = await admin.req("POST", "/admin/platform-jobs", listed({ title: "Data Engineer", description: "A".repeat(400) }));
    await admin.req("POST", `/admin/platform-jobs/${d.body.id}/publish`);
    const s = await anon(`/jobs?listedBy=platform&q=Infosys`);
    const hit = s.body.items.find((j: any) => j.id === d.body.id);
    expect(hit.listedByPlatform).toBe(true);
    expect(hit.employerName).toBe("Infosys");
    expect(hit.company.name).toBe("Connect");
    expect(hit.applyUrl).toBeUndefined();
    const v = await anon(`/jobs/${d.body.id}`);
    expect(v.body.detailsLocked).toBe(true);
    expect(v.body.applyUrl).toBeNull();
    expect(v.body.description.length).toBeLessThan(300);
    const m = await member.req("GET", `/jobs/${d.body.id}`);
    expect(m.body.detailsLocked).toBe(false);
    expect(m.body.applyUrl).toBe("https://careers.infosys.example/jobs/123");
    expect(m.body.description).toHaveLength(400);
    expect(m.body.canManage).toBe(false);
    expect((await admin.req("GET", `/jobs/${d.body.id}`)).body.canManage).toBe(true);
    // Company search and suggestions leave the platform company out.
    expect((await anon(`/search?type=companies&q=Connect`)).body.items).toHaveLength(0);
    // Company-only filter leaves listed jobs out.
    expect((await anon(`/jobs?listedBy=companies`)).body.items.some((j: any) => j.listedByPlatform)).toBe(false);
  });

  it("members apply on the employer's site; the visit is counted and shows for 30 days", async () => {
    const d = await admin.req("POST", "/admin/platform-jobs", listed({ title: "Click Job" }));
    await admin.req("POST", `/admin/platform-jobs/${d.body.id}/publish`);
    expect((await member.req("POST", `/jobs/${d.body.id}/apply`, {})).status).toBe(400);
    const c = await member.req("POST", `/jobs/${d.body.id}/apply-click`);
    expect(c.status).toBe(200);
    expect(c.body.applyUrl).toMatch(/^https:/);
    await member.req("POST", `/jobs/${d.body.id}/apply-click`);
    const v = await member.req("GET", `/jobs/${d.body.id}`);
    expect(v.body.myApplyClick).not.toBeNull();
    const list = await admin.req("GET", "/admin/platform-jobs");
    expect(list.body.items.find((j: any) => j.id === d.body.id).applyClicks).toBe(1);
    await ctx.sql`UPDATE job_apply_clicks SET expires_at = now() - interval '1 minute' WHERE job_id = ${d.body.id}`;
    expect((await member.req("GET", `/jobs/${d.body.id}`)).body.myApplyClick).toBeNull();
    expect((await admin.req("POST", `/jobs/${d.body.id}/apply-click`)).status).toBe(403);
  });

  it("must-have certifications block the apply link", async () => {
    const [cert] = await ctx.sql`SELECT id, name FROM cert_catalog WHERE active LIMIT 1`;
    const d = await admin.req("POST", "/admin/platform-jobs", listed({ title: "Cert Job", requiredCertIds: [cert.id] }));
    await admin.req("POST", `/admin/platform-jobs/${d.body.id}/publish`);
    const u = await signup(ctx.app, ctx.sql, { name: "No Cert" });
    expect((await u.req("POST", `/jobs/${d.body.id}/apply-click`)).status).toBe(422);
    await u.req("POST", "/me/certifications", { catalogId: cert.id, name: cert.name, issuer: "x", issuedOn: "2024-01-01" });
    expect((await u.req("POST", `/jobs/${d.body.id}/apply-click`)).status).toBe(200);
  });

  it("closes after 60 days, can be renewed, closed and deleted, and every change is audited", async () => {
    const d = await admin.req("POST", "/admin/platform-jobs", listed({ title: "Aging Job" }));
    await admin.req("POST", `/admin/platform-jobs/${d.body.id}/publish`);
    await sweepJobs(ctx.sql, new Date(Date.now() + 61 * DAY));
    expect((await anon(`/jobs/${d.body.id}`)).body.status).toBe("auto_closed");
    expect((await admin.req("POST", `/admin/platform-jobs/${d.body.id}/renew`)).status).toBe(200);
    expect((await admin.req("PATCH", `/admin/platform-jobs/${d.body.id}`, { employerName: "TCS" })).status).toBe(200);
    expect((await anon(`/jobs/${d.body.id}`)).body.employerName).toBe("TCS");
    expect((await admin.req("POST", `/admin/platform-jobs/${d.body.id}/close`, {})).status).toBe(200);
    expect((await admin.req("DELETE", `/admin/platform-jobs/${d.body.id}`)).status).toBe(200);
    expect((await anon(`/jobs/${d.body.id}`)).status).toBe(404);
    const a = await ctx.sql`SELECT action FROM audit_log WHERE target_id = ${d.body.id} ORDER BY id`;
    expect(a.map((r) => r.action)).toEqual(expect.arrayContaining(["platform_job.create", "platform_job.publish", "platform_job.renew", "platform_job.update", "platform_job.close", "platform_job.delete"]));
  });

  it("company jobs still need salary and visa fields, and admins cannot manage them from the console", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "acmeco.example");
    const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(I.role, I.loc, { salaryMin: null, salaryMax: null }));
    expect((await owner.req("POST", `/jobs/${j.body.id}/publish`)).status).toBe(422);
    expect((await admin.req("PATCH", `/admin/platform-jobs/${j.body.id}`, { title: "Hijack" })).status).toBe(404);
  });
});
