import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepApplications, sweepJobs } from "../src/sweeps.js";
import { addMember, ids, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => { ctx = await setup(); T = await ids(ctx.sql); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const DAY = 864e5;
const types = async (c: any) => (await c.req("GET", "/notifications")).body.map((n: any) => n.type);

async function openJob(domain: string, over: Record<string, unknown> = {}) {
  const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, domain);
  const recruiter = await signup(ctx.app, ctx.sql, { name: "Recruiter" });
  await addMember(ctx.app, ctx.sql, owner, companyId, domain, recruiter, "recruiter");
  const j = await recruiter.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc, over));
  const p = await recruiter.req("POST", `/jobs/${j.body.id}/publish`);
  if (p.status !== 200) throw new Error(JSON.stringify(p.body));
  return { owner, recruiter, companyId, jobId: j.body.id as string };
}
async function applicant() {
  const a = await signup(ctx.app, ctx.sql, { fresher: true });
  await readyProfile(a, T.role, true);
  return a;
}
const search = async (q = `locationId=${T.loc}&roleId=${T.role}`) => JSON.parse((await ctx.app.inject({ method: "GET", url: `/jobs?${q}` })).body);

describe("jobs (JOB)", () => {
  it("blocks publishing without salary range and visa fields, with clear messages (acceptance criterion)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "j1.test");
    const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc, { salaryMin: null, salaryMax: null, visaSponsorship: null, hiringForeigners: null }));
    const p = await owner.req("POST", `/jobs/${j.body.id}/publish`);
    expect(p.status).toBe(422);
    expect(p.body.error.details.map((d: any) => d.field).sort()).toEqual(["hiringForeigners", "salaryMax", "salaryMin", "visaSponsorship"]);
    await owner.req("PATCH", `/jobs/${j.body.id}`, { salaryMin: 1000000, salaryMax: 2500000, visaSponsorship: true, hiringForeigners: true });
    const p2 = await owner.req("POST", `/jobs/${j.body.id}/publish`);
    expect(p2.body.error.details[0].message).toMatch(/2 times/);
    await owner.req("PATCH", `/jobs/${j.body.id}`, { salaryMax: 2000000 });
    expect((await owner.req("POST", `/jobs/${j.body.id}/publish`)).status).toBe(200);
  });

  it("logs salary and visa changes on open jobs as Updated (JOB-06)", async () => {
    const { recruiter, jobId } = await openJob("j2.test");
    const r = await recruiter.req("PATCH", `/jobs/${jobId}`, { salaryMin: 2100000 });
    expect(r.body.termsUpdated).toBe(true);
    expect((await recruiter.req("GET", `/jobs/${jobId}`)).body.termsUpdatedAt).toBeTruthy();
    expect((await recruiter.req("PATCH", `/jobs/${jobId}`, { salaryMin: null })).status).toBe(422);
  });

  it("search returns only open jobs, with filters and salary sort (SRCH-01/02)", async () => {
    const { jobId } = await openJob("j3.test", { salaryMin: 4000000, salaryMax: 6000000, workMode: "remote" });
    const res = await search();
    expect(res.items.map((i: any) => i.id)).toContain(jobId);
    expect((await search(`locationId=${T.loc2}&roleId=${T.role}`)).items.map((i: any) => i.id)).not.toContain(jobId);
    expect((await search(`locationId=${T.loc}&roleId=${T.role}&workMode=onsite`)).items.map((i: any) => i.id)).not.toContain(jobId);
    expect((await search(`locationId=${T.loc}&roleId=${T.role}&minSalary=5500000`)).items.map((i: any) => i.id)).toEqual([jobId]);
    expect((await search(`locationId=${T.loc}&roleId=${T.role}&sort=salary`)).items[0].id).toBe(jobId);
  });

  it("auto-closes jobs after 60 days unless renewed (A1)", async () => {
    const { recruiter, jobId } = await openJob("j4.test");
    await sweepJobs(ctx.sql, new Date(Date.now() + 61 * DAY));
    expect((await recruiter.req("GET", `/jobs/${jobId}`)).body.status).toBe("auto_closed");
    await recruiter.req("POST", `/jobs/${jobId}/renew`);
    expect((await recruiter.req("GET", `/jobs/${jobId}`)).body.status).toBe("open");
  });
});

describe("applications (APP)", () => {
  it("apply and track: the company is notified and the applicant sees each change with its date (acceptance criterion)", async () => {
    const { recruiter, owner, jobId } = await openJob("a1.test");
    const a = await applicant();
    const r = await a.req("POST", `/jobs/${jobId}/apply`, { note: "Keen to join" });
    expect(r.status).toBe(201);
    expect(await types(recruiter)).toContain("application_received");
    expect(await types(owner)).toContain("application_received");
    let job = (await a.req("GET", `/jobs/${jobId}`)).body;
    expect(job.myApplications[0].status).toBe("applied");
    // Opening the applicant sets Viewed (APP-06).
    await recruiter.req("GET", `/applications/${r.body.id}`);
    await recruiter.req("POST", `/applications/${r.body.id}/status`, { status: "shortlisted" });
    job = (await a.req("GET", `/jobs/${jobId}`)).body;
    expect(job.myApplications[0].timeline.map((t: any) => t.status)).toEqual(["applied", "viewed", "shortlisted"]);
    expect(job.myApplications[0].timeline.every((t: any) => t.at)).toBe(true);
    expect(job.counters).toEqual({ applications: 1, reviewed: 1 });
    expect(await types(a)).toContain("application_status_changed");
    const texts = (await a.req("GET", "/notifications")).body.map((n: any) => n.text);
    expect(texts.some((t: string) => t.startsWith("Congratulations! You've been shortlisted"))).toBe(true);
  });

  it("shows recruiters the applicant's latest profile, with contact details (A7, 17 Dec; D8)", async () => {
    const { recruiter, jobId } = await openJob("latest7.test");
    const a = await applicant();
    const id = (await a.req("POST", `/jobs/${jobId}/apply`, {})).body.id;
    await a.req("PATCH", "/me/profile", { headline: "Changed after applying" });
    const r = (await recruiter.req("GET", `/applications/${id}`)).body;
    expect(r.profile.headline).toBe("Changed after applying");
    expect(r.profile.contact.email).toBeTruthy();
    expect(r.profileSnapshot).toBeUndefined();
    const list = (await recruiter.req("GET", `/jobs/${jobId}/applications`)).body.items;
    expect(list[0].headline).toBe("Changed after applying");
    expect(list[0].profile).toHaveProperty("isFresher");
  });

  it("requires a minimum profile and allows one active application per job (APP-01/02)", async () => {
    const { jobId } = await openJob("a2.test");
    const bare = await signup(ctx.app, ctx.sql);
    const r = await bare.req("POST", `/jobs/${jobId}/apply`, {});
    expect(r.status).toBe(422);
    expect(r.body.error.details.length).toBe(3);
    const a = await applicant();
    expect((await a.req("POST", `/jobs/${jobId}/apply`, {})).status).toBe(201);
    expect((await a.req("POST", `/jobs/${jobId}/apply`, {})).status).toBe(409);
  });

  it("warns on day 23, expires on day 30, and allows reapplying while open (30-day expiry criterion)", async () => {
    const { recruiter, jobId } = await openJob("a3.test");
    const a = await applicant();
    const app = (await a.req("POST", `/jobs/${jobId}/apply`, {})).body.id;
    await sweepApplications(ctx.sql, new Date(Date.now() + 23.1 * DAY));
    expect(await types(a)).toContain("application_expiring");
    await sweepApplications(ctx.sql, new Date(Date.now() + 30.1 * DAY));
    expect((await a.req("GET", "/me/applications")).body[0].status).toBe("expired");
    expect(await types(a)).toContain("application_expired");
    // Expired applications leave the recruiter's active list.
    expect((await recruiter.req("GET", `/jobs/${jobId}/applications`)).body.items.map((i: any) => i.id)).not.toContain(app);
    expect((await a.req("POST", `/jobs/${jobId}/apply`, {})).status).toBe(201);
  });

  it("shortlisting restarts the 30-day timer (A2)", async () => {
    const { recruiter, jobId } = await openJob("a4.test");
    const a = await applicant();
    const app = (await a.req("POST", `/jobs/${jobId}/apply`, {})).body.id;
    await ctx.sql`UPDATE applications SET submitted_at = now() - interval '25 days', expires_at = now() + interval '5 days' WHERE id = ${app}`;
    await recruiter.req("POST", `/applications/${app}/status`, { status: "shortlisted" });
    await sweepApplications(ctx.sql, new Date(Date.now() + 10 * DAY));
    expect((await a.req("GET", "/me/applications")).body[0].status).toBe("shortlisted");
  });

  it("finalizing removes the job from search and tells active applicants (acceptance criterion)", async () => {
    const { recruiter, jobId } = await openJob("a5.test");
    const a = await applicant();
    await a.req("POST", `/jobs/${jobId}/apply`, {});
    expect((await search()).items.map((i: any) => i.id)).toContain(jobId);
    await recruiter.req("POST", `/jobs/${jobId}/finalize`, { hiredCount: 1 });
    expect((await search()).items.map((i: any) => i.id)).not.toContain(jobId);
    const job = (await a.req("GET", `/jobs/${jobId}`)).body;
    expect(job.status).toBe("finalized");
    expect(job.myApplications[0].status).toBe("position_finalized");
    expect(await types(a)).toContain("job_finalized");
  });

  it("deleting a job shows Job removed to applicants (JOB-05)", async () => {
    const { recruiter, jobId } = await openJob("a6.test");
    const a = await applicant();
    await a.req("POST", `/jobs/${jobId}/apply`, {});
    await recruiter.req("DELETE", `/jobs/${jobId}`);
    expect((await a.req("GET", "/me/applications")).body[0].status).toBe("job_removed");
    expect((await a.req("GET", `/jobs/${jobId}`)).status).toBe(200);
    const stranger = await signup(ctx.app, ctx.sql);
    expect((await stranger.req("GET", `/jobs/${jobId}`)).status).toBe(404);
  });

  it("shows applications only to Recruiter-and-above of the hiring company (APP-08) and supports bulk reject", async () => {
    const { owner, recruiter, companyId, jobId } = await openJob("a7.test");
    const a1 = await applicant();
    const a2 = await applicant();
    const id1 = (await a1.req("POST", `/jobs/${jobId}/apply`, {})).body.id;
    const id2 = (await a2.req("POST", `/jobs/${jobId}/apply`, {})).body.id;
    const editor = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, owner, companyId, "a7.test", editor, "content_editor");
    expect((await editor.req("GET", `/jobs/${jobId}/applications`)).status).toBe(403);
    expect((await a1.req("GET", `/applications/${id2}`)).status).toBe(403);
    const r = await recruiter.req("POST", `/jobs/${jobId}/applications/bulk-reject`, { applicationIds: [id1, id2], reason: "closer_match" });
    expect(r.body.rejected).toBe(2);
  });
});
