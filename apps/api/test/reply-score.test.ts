import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepApplications, sweepJobs } from "../src/sweeps.js";
import { ids, readyProfile, setup, signup, validJob, verifiedCompany, type Client } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => { ctx = await setup(); T = await ids(ctx.sql); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

async function openJob(owner: Client, companyId: string) {
  const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc));
  expect((await owner.req("POST", `/jobs/${j.body.id}/publish`)).status).toBe(200);
  return j.body.id as string;
}
/** Someone applies; the application is then dated `daysAgo` days back. */
async function apply(jobId: string, daysAgo = 0) {
  const a = await signup(ctx.app, ctx.sql, { fresher: true });
  await readyProfile(a, T.role, true);
  const r = await a.req("POST", `/jobs/${jobId}/apply`, {});
  expect(r.status).toBe(201);
  if (daysAgo) await ctx.sql`UPDATE applications SET submitted_at = now() - ${daysAgo + " days"}::interval, expires_at = now() + ${30 - daysAgo + " days"}::interval WHERE id = ${r.body.id}`;
  return { id: r.body.id as string, user: a };
}
const visit = async (url: string) => JSON.parse((await ctx.app.inject({ method: "GET", url })).body);
const setStatus = (c: Client, id: string, status: string) => c.req("POST", `/applications/${id}/status`, { status, ...(status === "rejected" && { reason: "closer_match" }) });

describe("company reply score (RP)", () => {
  it("shows how often and how fast a company answers, on its page, its jobs and the job list", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "rp1.test");
    const jobId = await openJob(owner, companyId);
    const apps = [];
    for (const days of [2, 3, 4, 5]) apps.push(await apply(jobId, days));
    for (const [i, s] of ["shortlisted", "interview", "hired", "rejected"].entries()) expect((await setStatus(owner, apps[i].id, s)).status).toBe(200);
    // Four count: too few for a score, and visitors are not told the numbers.
    let c = await visit(`/companies/${companyId}`);
    expect(c.replyScore).toEqual({ level: null, rate: null, medianDays: null });
    expect(c.replyScoreDetail).toBeNull();
    const fifth = await apply(jobId, 10);
    await setStatus(owner, fifth.id, "rejected");
    c = await visit(`/companies/${companyId}`);
    expect(c.replyScore).toEqual({ level: "fast", rate: 100, medianDays: 4 });
    expect((await visit(`/jobs/${jobId}`)).companyReplyScore).toEqual(c.replyScore);
    const list = await visit(`/jobs?companyId=${companyId}`);
    expect(list.items[0].companyReplyScore).toEqual(c.replyScore);
  });

  it("counts silence: viewed is not an answer, 14 days without one lowers the score, a late answer repairs it", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "rp2.test");
    const jobId = await openJob(owner, companyId);
    for (let i = 0; i < 4; i++) await setStatus(owner, (await apply(jobId, 1)).id, "rejected");
    const recent = await apply(jobId, 13);
    const old = await apply(jobId, 15);
    await owner.req("GET", `/applications/${old.id}`); // marks it Viewed
    let mine = (await owner.req("GET", `/companies/${companyId}`)).body;
    expect(mine.replyScoreDetail).toEqual({ counted: 5, answered: 4, waiting: 2, overdue: 1 });
    expect(mine.replyScore).toMatchObject({ level: "fast", rate: 80 });
    await setStatus(owner, old.id, "shortlisted");
    // Withdrawn before any answer: left out.
    await recent.user.req("POST", `/applications/${recent.id}/withdraw`);
    mine = (await owner.req("GET", `/companies/${companyId}`)).body;
    expect(mine.replyScoreDetail).toEqual({ counted: 5, answered: 5, waiting: 0, overdue: 0 });
    // Outsiders never see the numbers behind it.
    expect((await old.user.req("GET", `/companies/${companyId}`)).body.replyScoreDetail).toBeNull();
  });

  it("does not credit the company for what the system does, or for deleting the job", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "rp3.test");
    const detail = async () => (await owner.req("GET", `/companies/${companyId}`)).body;
    const expiring = await openJob(owner, companyId);
    for (let i = 0; i < 2; i++) await apply(expiring, 29);
    await sweepApplications(ctx.sql, new Date(Date.now() + 2 * 864e5));
    const closing = await openJob(owner, companyId);
    await apply(closing);
    await ctx.sql`UPDATE jobs SET expires_at = now() - interval '1 minute' WHERE id = ${closing}`;
    await sweepJobs(ctx.sql);
    const deleted = await openJob(owner, companyId);
    await apply(deleted);
    await owner.req("DELETE", `/jobs/${deleted}`);
    expect((await detail()).replyScoreDetail).toMatchObject({ counted: 4, answered: 0 });
    // Finalizing tells every applicant, so it is an answer.
    const filled = await openJob(owner, companyId);
    await apply(filled);
    await owner.req("POST", `/jobs/${filled}/finalize`, {});
    const c = await detail();
    expect(c.replyScoreDetail).toMatchObject({ counted: 5, answered: 1 });
    expect(c.replyScore).toMatchObject({ level: "rarely", rate: 20 });
    // Older than 6 months: no longer counted.
    await ctx.sql`UPDATE applications SET submitted_at = now() - interval '181 days' WHERE job_id IN (SELECT id FROM jobs WHERE company_id = ${companyId})`;
    expect((await detail()).replyScoreDetail).toEqual({ counted: 0, answered: 0, waiting: 0, overdue: 0 });
  });

  it("gives no score to jobs listed by the platform, which are applied for elsewhere", async () => {
    const admin = await signup(ctx.app, ctx.sql);
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    const { hiringType: _, ...job } = validJob(T.role, T.loc) as any;
    const r = await admin.req("POST", "/admin/platform-jobs", { ...job, employerName: "Infosys", applyUrl: "https://careers.infosys.example/jobs/1" });
    expect(r.status).toBe(201);
    const [p] = await ctx.sql`SELECT id FROM companies WHERE is_platform`;
    expect((await visit(`/companies/${p.id}`)).replyScore).toBeNull();
    expect((await admin.req("GET", `/jobs/${r.body.id}`)).body.companyReplyScore).toBeNull();
  });
});
