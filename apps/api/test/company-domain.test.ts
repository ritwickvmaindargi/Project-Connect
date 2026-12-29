import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPublicMailDomain, unverifyPublicMailCompanies } from "../src/lib/company-domain.js";
import { addMember, setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const company = (over: Record<string, unknown> = {}) => ({ name: "Tata Consultancy Services", type: "company", industry: "it", sizeBand: "1-10", website: "https://www.tcs.com", domain: "tcs.com", yourTitle: "CEO", yourStartDate: "2020-01-01", ...over });

describe("a company needs its own email domain (Ritwick, 29 Dec; SF3-SF5)", () => {
  it("knows free and throwaway mail services from company domains", () => {
    for (const d of ["gmail.com", "GMAIL.com", "yahoo.co.in", "rediffmail.com", "outlook.com", "zohomail.in", "proton.me", "mailinator.com", "mail.yopmail.com"]) expect(isPublicMailDomain(d), d).toBe(true);
    for (const d of ["tcs.com", "infosys.com", "google.com", "zohocorp.com", "procohort.com", "example.co.in", "mygmail.example.com"]) expect(isPublicMailDomain(d), d).toBe(false);
  });

  it("refuses a page on a free email service", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const r = await u.req("POST", "/companies", company({ domain: "gmail.com" }));
    expect(r.status).toBe(400);
    expect(r.body.error.details[0]).toMatchObject({ field: "domain" });
    expect((await ctx.sql`SELECT 1 FROM companies WHERE domain = 'gmail.com'`).length).toBe(0);
  });

  it("the website must be on the email domain, at creation and in later edits", async () => {
    const u = await signup(ctx.app, ctx.sql);
    expect((await u.req("POST", "/companies", company({ domain: "unrelated.test" }))).body.error.details[0]).toMatchObject({ field: "website" });
    expect((await u.req("POST", "/companies", company({ domain: "unrelated.test", website: "https://unrelated.test.evil.test" }))).status).toBe(400);
    const ok = await u.req("POST", "/companies", company({ domain: "mail.unrelated.test", website: "https://www.unrelated.test/about" }));
    expect(ok.status).toBe(201);
    expect((await u.req("PATCH", `/companies/${ok.body.id}`, { website: "https://www.tcs.com" })).status).toBe(400);
    expect((await u.req("PATCH", `/companies/${ok.body.id}`, { website: "https://careers.mail.unrelated.test" })).status).toBe(200);
  });

  it("a page made on a free email service before the rule can no longer be verified", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const c = await u.req("POST", "/companies", company({ domain: "early.test", website: "https://early.test" }));
    await u.req("POST", `/companies/${c.body.id}/work-email/start`, { workEmail: "me@early.test" });
    await ctx.sql`UPDATE companies SET domain = 'gmail.com' WHERE id = ${c.body.id}`;
    expect((await u.req("POST", `/companies/${c.body.id}/work-email/start`, { workEmail: "me@gmail.com" })).status).toBe(400);
    expect((await u.req("POST", `/companies/${c.body.id}/work-email/confirm`, { code: "123456" })).body.error.details[0]).toMatchObject({ field: "code" });
  });

  it("companies already verified that way lose it once; others are untouched", async () => {
    const bad = await verifiedCompany(ctx.app, ctx.sql, "was-free.test");
    const good = await verifiedCompany(ctx.app, ctx.sql, "real-co.test");
    const staff = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, bad.owner, bad.companyId, "was-free.test", staff, "recruiter");
    await ctx.sql`UPDATE companies SET domain = 'rediffmail.com' WHERE id = ${bad.companyId}`;
    const [{ id: role }] = await ctx.sql`SELECT id FROM roles LIMIT 1`;
    const [job] = await ctx.sql`INSERT INTO jobs (company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max, openings, status, published_at, expires_at)
      VALUES (${bad.companyId}, ${bad.owner.id}, 'Engineer', ${role}, 'x', 'remote', 'full_time', 0, 2, 1, 'open', now(), now() + interval '60 days') RETURNING id`;
    expect(await unverifyPublicMailCompanies(ctx.sql)).toEqual([bad.companyId]);
    expect(await unverifyPublicMailCompanies(ctx.sql)).toEqual([]);
    expect((await bad.owner.req("GET", `/companies/${bad.companyId}`)).body.verified).toBe(false);
    expect((await good.owner.req("GET", `/companies/${good.companyId}`)).body.verified).toBe(true);
    const st = await ctx.sql`SELECT DISTINCT status FROM employment_entries WHERE company_id = ${bad.companyId}`;
    expect(st.map((x) => x.status)).toEqual(["not_verified"]);
    expect((await bad.owner.req("GET", "/notifications")).body[0].text).toContain("no longer verified");
    const seeker = await signup(ctx.app, ctx.sql, { fresher: true });
    expect((await seeker.req("POST", `/jobs/${job.id}/apply`, {})).body.error.message).toBe("This job is not open for applications");
  });
});
