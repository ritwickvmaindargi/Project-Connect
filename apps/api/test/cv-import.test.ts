import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256 } from "../src/lib/crypto.js";
import { generalCvDocx, generalCvPdf, linkedInPdf } from "./fixtures/cv-files.js";
import { setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const read = async (file: Buffer, type: string) => {
  const r = await ctx.app.inject({ method: "POST", url: "/import/cv", payload: file, headers: { "content-type": type } });
  return { status: r.statusCode, body: JSON.parse(r.body) };
};
const job = (over: Record<string, unknown> = {}) => ({ companyName: "Globex Analytics", title: "Data Analyst", employmentType: "full_time", startDate: "2019-02-01", endDate: "2022-01-01", isCurrent: false, ...over });

describe("sign up with a CV or LinkedIn PDF (21 Dec)", () => {
  it("reads a LinkedIn profile PDF: name, headline, city, jobs (two roles at one company), education, skills and certifications", async () => {
    const r = await read(await linkedInPdf(), PDF);
    expect(r.status).toBe(200);
    const d = r.body;
    expect(d.source).toBe("linkedin_pdf");
    expect(d).toMatchObject({ name: "Priya Sharma", email: "priya.sharma@example.com", headline: "Senior DevOps Engineer at Nimbus Cloud | AWS | Kubernetes" });
    expect(d.location?.name).toBe("Pune");
    expect(d.experience.map((j: any) => [j.companyName, j.title, j.startDate, j.endDate, j.isCurrent])).toEqual([
      ["Nimbus Cloud Pvt Ltd", "Senior DevOps Engineer", "2023-04-01", null, true],
      ["Nimbus Cloud Pvt Ltd", "DevOps Engineer", "2021-09-01", "2023-03-01", false],
      ["Infosys", "Systems Engineer", "2016-07-01", "2021-08-01", false],
    ]);
    expect(d.education[0]).toMatchObject({ institution: "Savitribai Phule Pune University", degree: "Bachelor of Engineering - BE", field: "Computer Engineering", startYear: 2012, endYear: 2016 });
    expect(d.skills.map((s: any) => s.name)).toEqual(expect.arrayContaining(["Kubernetes", "Terraform", "Python", "AWS", "Azure"]));
    expect(d.certifications.map((c: any) => c.name)).toHaveLength(2);
    expect(d.certifications[0].issuer).toBe("Amazon Web Services");
  });

  it("reads a general CV the same way from PDF and from Word", async () => {
    for (const [file, type] of [[await generalCvPdf(), PDF], [await generalCvDocx(), DOCX]] as const) {
      const { status, body: d } = await read(file, type);
      expect(status).toBe(200);
      expect(d).toMatchObject({ source: "cv", name: "Rahul Verma", email: "rahul.verma@example.com", phone: "+91 98765 43210", headline: "Digital Marketing Manager" });
      expect(d.location?.name).toBe("Mumbai");
      expect(d.experience.map((j: any) => [j.companyName, j.title, j.employmentType])).toEqual([
        ["Brightleaf Media", "Marketing Manager", "full_time"], ["Acme Retail Ltd", "Digital Marketing Executive", "full_time"], ["Startup Hub", "Marketing Intern", "intern"],
      ]);
      expect(d.education.map((e: any) => [e.degree, e.institution, e.startYear])).toEqual([["MBA", "Symbiosis Institute of Business Management", 2016], ["B.Com", "Mumbai University", 2013]]);
      expect(d.skills.map((s: any) => s.name)).toEqual(expect.arrayContaining(["SEO", "Google Ads", "Google Analytics"]));
      expect(d.certifications[0]).toMatchObject({ name: "Google Ads Search Certification", issuedOn: "2022-03-01" });
    }
  });

  it("refuses files that are not a readable CV, and does not keep the file", async () => {
    expect((await read(Buffer.from("this is not a pdf at all, just some text pretending"), PDF)).status).toBe(400);
    const r = await ctx.app.inject({ method: "POST", url: "/import/cv", payload: "hello", headers: { "content-type": "text/plain" } });
    expect(r.statusCode).toBe(400);
    const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM media`;
    await read(await linkedInPdf(), PDF);
    expect((await ctx.sql`SELECT count(*)::int AS n FROM media`)[0].n).toBe(n);
  });

  it("marks a job already on Cohort so it can go to the company for approval", async () => {
    const { companyId } = await verifiedCompany(ctx.app, ctx.sql, "infosys.test"); // company name INFOSYS
    const d = (await read(await linkedInPdf(), PDF)).body;
    expect(d.experience[2].companyOnCohort).toMatchObject({ id: companyId, verified: true });
    expect(d.experience[0].companyOnCohort).toBeNull();
  });

  it("adds only what the person kept on the review page; work history shows as Pending verification to everyone", async () => {
    const me = await signup(ctx.app, ctx.sql, { name: "Priya Sharma" });
    const d = (await read(await linkedInPdf(), PDF)).body;
    const r = await me.req("POST", "/me/import", {
      source: d.source, headline: d.headline, summary: d.summary, locationId: d.location.id, skillIds: d.skills.map((s: any) => s.id),
      experience: d.experience.slice(0, 2).map(({ companyOnCohort, ...j }: any) => j),
      education: d.education,
      certifications: [{ ...d.certifications[0], issuedOn: "2023-06-01" }],
    });
    expect(r.status).toBe(200);
    expect(r.body.added).toMatchObject({ experience: 2, education: 1, certifications: 1 });
    const pub = JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${me.id}` })).body);
    expect(pub.headline).toBe(d.headline);
    expect(pub.outsideExperience.map((o: any) => [o.companyName, o.status])).toEqual([["Nimbus Cloud Pvt Ltd", "pending_verification"], ["Nimbus Cloud Pvt Ltd", "pending_verification"]]);
    expect(pub.outsideExperience[0].source).toBeUndefined(); // private detail
    expect(pub.certifications).toHaveLength(1);
    // Imported certifications are not each posted to the feed (CV7).
    const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM posts WHERE author_user_id = ${me.id}`;
    expect(n).toBe(0);
    // Importing the same file again adds nothing twice.
    const again = await me.req("POST", "/me/import", { source: d.source, experience: d.experience.slice(0, 2).map(({ companyOnCohort, ...j }: any) => j), education: d.education });
    expect(again.body.added).toMatchObject({ experience: 0, education: 0 });
    // A Pending verification job counts as work experience for applying (APP-01).
    const self = (await me.req("GET", "/me")).body;
    expect(JSON.stringify(self.applyReadiness ?? [])).not.toMatch(/work experience/);
  });

  it("Freshers and Students cannot import work history (17 Dec rule)", async () => {
    const f = await signup(ctx.app, ctx.sql, { fresher: true });
    expect((await f.req("POST", "/me/import", { source: "cv", experience: [job()] })).status).toBe(403);
    expect((await f.req("POST", "/me/import", { source: "cv", education: [{ institution: "Mumbai University", degree: "B.Com", startYear: 2013, endYear: 2016 }] })).status).toBe(200);
  });
});

describe("work history at companies not on Cohort (Ritwick, 21 Dec)", () => {
  it("anyone can add one by hand; it is Pending verification and can be edited or deleted", async () => {
    const me = await signup(ctx.app, ctx.sql);
    const add = await me.req("POST", "/me/outside-employment", job());
    expect(add.status).toBe(201);
    expect((await me.req("POST", "/me/outside-employment", job({ endDate: "2018-01-01" }))).status).toBe(400);
    expect((await me.req("PUT", `/me/outside-employment/${add.body.id}`, job({ title: "Senior Data Analyst" }))).status).toBe(200);
    const pub = JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${me.id}` })).body);
    expect(pub.outsideExperience[0]).toMatchObject({ title: "Senior Data Analyst", status: "pending_verification" });
    const other = await signup(ctx.app, ctx.sql);
    expect((await other.req("DELETE", `/me/outside-employment/${add.body.id}`)).status).toBe(404);
    expect((await me.req("DELETE", `/me/outside-employment/${add.body.id}`)).status).toBe(200);
  });

  it("when the company joins, the job moves to it and waits for the company's approval", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "globex.test"); // company name GLOBEX
    const me = await signup(ctx.app, ctx.sql);
    const add = await me.req("POST", "/me/outside-employment", job({ companyName: "Globex", isCurrent: true, endDate: null }));
    const self = (await me.req("GET", "/me")).body;
    expect(self.profile.outsideExperience[0].companyOnCohort).toMatchObject({ id: companyId });
    const mv = await me.req("POST", `/me/outside-employment/${add.body.id}/move`, { companyId });
    expect(mv.status).toBe(201);
    expect(mv.body.status).toBe("pending");
    const pub = JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${me.id}` })).body);
    expect(pub.outsideExperience).toHaveLength(0);
    expect(pub.experience[0]).toMatchObject({ title: "Data Analyst", status: "pending", company: { id: companyId } });
    const notes = (await owner.req("GET", "/notifications")).body.map((n: any) => n.type);
    expect(notes).toContain("employment_approval_requested");
  });
});

describe("sign in with LinkedIn (21 Dec)", () => {
  it("is hidden until LinkedIn keys are set", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/auth/providers" });
    expect(JSON.parse(r.body)).toEqual({ google: false, linkedin: false });
    const s = await ctx.app.inject({ method: "GET", url: "/auth/linkedin/start" });
    expect(s.statusCode).toBe(302);
    expect(s.headers.location).toMatch(/\/login\?linkedin=off$/);
  });

  it("a callback without the matching state is refused", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/auth/linkedin/callback?code=abc&state=forged" });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toMatch(/linkedin=failed$/);
  });

  it("a new member finishes sign-up with career stage, 18+ and terms; the email LinkedIn verified needs no link", async () => {
    const token = "li-test-token-0123456789abcdef";
    await ctx.sql`INSERT INTO pending_social_signups (token_hash, provider, subject, email, email_verified, name, expires_at)
                  VALUES (${sha256(token)}, 'linkedin', 'li-sub-1', 'neha@example.com', true, 'Neha Kapoor', now() + interval '30 minutes')`;
    const p = await ctx.app.inject({ method: "GET", url: `/auth/linkedin/pending/${token}` });
    expect(JSON.parse(p.body)).toMatchObject({ name: "Neha Kapoor", email: "neha@example.com" });
    const missing = await ctx.app.inject({ method: "POST", url: "/auth/linkedin/complete", payload: { token, careerStage: "working", confirmAge18: false, acceptTerms: true } });
    expect(missing.statusCode).toBe(400);
    const r = await ctx.app.inject({ method: "POST", url: "/auth/linkedin/complete", payload: { token, careerStage: "working", confirmAge18: true, acceptTerms: true } });
    expect(r.statusCode).toBe(201);
    const [u] = await ctx.sql`SELECT linkedin_sub, email_verified_at, password_hash FROM users WHERE email = 'neha@example.com'`;
    expect(u).toMatchObject({ linkedin_sub: "li-sub-1", password_hash: null });
    expect(u.email_verified_at).not.toBeNull();
    // The link works once.
    expect((await ctx.app.inject({ method: "POST", url: "/auth/linkedin/complete", payload: { token, careerStage: "working", confirmAge18: true, acceptTerms: true } })).statusCode).toBe(400);
  });

  it("an expired LinkedIn sign-up cannot be finished", async () => {
    const token = "li-test-token-expired-0123456789";
    await ctx.sql`INSERT INTO pending_social_signups (token_hash, provider, subject, email, email_verified, name, expires_at)
                  VALUES (${sha256(token)}, 'linkedin', 'li-sub-2', 'old@example.com', true, 'Old', now() - interval '1 minute')`;
    const r = await ctx.app.inject({ method: "POST", url: "/auth/linkedin/complete", payload: { token, careerStage: "working", confirmAge18: true, acceptTerms: true } });
    expect(r.statusCode).toBe(400);
  });
});
