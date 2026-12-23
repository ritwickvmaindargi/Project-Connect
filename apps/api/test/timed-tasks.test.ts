import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../src/config.js";
import { sendTimedEmails } from "../src/lib/timed-emails.js";
import { runAllSweeps, startSweepTimer, sweepApplications, sweepJobs } from "../src/sweeps.js";
import { ids, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => { ctx = await setup(); T = await ids(ctx.sql); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });
beforeEach(async () => { await ctx.sql`DELETE FROM timed_emails`; config.timedEmailsDailyMax = 25; });

const DAY = 864e5;
const outbox = async (to: string, like: string) => (await ctx.sql`SELECT count(*)::int AS n FROM dev_outbox WHERE to_email = ${to} AND subject LIKE ${like}`)[0].n;

async function jobWithApplicants(domain: string, n: number) {
  const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, domain);
  const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc));
  await owner.req("POST", `/jobs/${j.body.id}/publish`);
  const people = [];
  for (let i = 0; i < n; i++) {
    const a = await signup(ctx.app, ctx.sql, { fresher: true });
    await readyProfile(a, T.role, true);
    const r = await a.req("POST", `/jobs/${j.body.id}/apply`, {});
    if (r.status !== 201) throw new Error(JSON.stringify(r.body));
    people.push({ ...a, applicationId: r.body.id as string });
  }
  return { owner, jobId: j.body.id as string, people };
}

describe("timed tasks on the live site", () => {
  it("run inside the API shortly after it starts: overdue applications expire and the applicant is emailed", async () => {
    const { people: [a] } = await jobWithApplicants("t1.test", 1);
    await ctx.sql`UPDATE applications SET expires_at = now() - interval '1 hour' WHERE id = ${a.applicationId}`;
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
    let ran: any;
    try {
      const done = new Promise((r) => startSweepTimer(ctx.sql, r));
      vi.advanceTimersByTime(90_000);
      vi.useRealTimers();
      ran = await done;
    } finally { vi.useRealTimers(); }
    expect(ran).toMatchObject({ msg: "sweeps", applications: 1, emails: 1 });
    expect((await a.req("GET", "/me/applications")).body[0].status).toBe("expired");
    expect(await outbox(a.email, "%expired after 30 days%")).toBe(1);
  });

  it("two processes at once expire an application and notify only once", async () => {
    const { people: [a] } = await jobWithApplicants("t2.test", 1);
    await ctx.sql`UPDATE applications SET expires_at = now() - interval '1 hour' WHERE id = ${a.applicationId}`;
    await Promise.all([runAllSweeps(ctx.sql), runAllSweeps(ctx.sql), runAllSweeps(ctx.sql)]);
    const types = (await a.req("GET", "/notifications")).body.map((n: any) => n.type);
    expect(types.filter((t: string) => t === "application_expired")).toHaveLength(1);
    expect(await outbox(a.email, "%expired after 30 days%")).toBe(1);
  });

  it("a shortlist given while the sweep is running wins over the expiry", async () => {
    const { people: [a] } = await jobWithApplicants("t3.test", 1);
    await ctx.sql`UPDATE applications SET expires_at = now() - interval '1 hour' WHERE id = ${a.applicationId}`;
    let sweep!: Promise<number>;
    await ctx.sql.begin(async (tx) => {
      // The recruiter's change is saved but not yet committed when the sweep picks up the application.
      await tx`UPDATE applications SET status = 'shortlisted', expires_at = now() + interval '30 days' WHERE id = ${a.applicationId}`;
      sweep = sweepApplications(ctx.sql);
      await new Promise((r) => setTimeout(r, 300));
    });
    await sweep;
    expect((await a.req("GET", "/me/applications")).body[0].status).toBe("shortlisted");
  });

  it("a closing job tells every applicant at once in the app, but emails wait for the daily limit", async () => {
    const { people, jobId } = await jobWithApplicants("t4.test", 3);
    config.timedEmailsDailyMax = 2;
    await ctx.sql`UPDATE jobs SET expires_at = now() - interval '1 hour' WHERE id = ${jobId}`;
    await sweepJobs(ctx.sql);
    for (const p of people) expect((await p.req("GET", "/notifications")).body[0].type).toBe("job_finalized");
    const now = Date.now();
    expect(await sendTimedEmails(ctx.sql, new Date(now))).toBe(2);
    expect(await sendTimedEmails(ctx.sql, new Date(now + 3_600_000))).toBe(0); // a restart does not reset the limit
    expect(await sendTimedEmails(ctx.sql, new Date(now + DAY + 1000))).toBe(2); // 3 applicants + the owner
    expect(await sendTimedEmails(ctx.sql, new Date(now + 3 * DAY))).toBe(0);
    for (const p of people) expect(await outbox(p.email, "The job%has closed.")).toBe(1);
  });

  it("respects email preferences and drops emails older than a week", async () => {
    const { people: [a, b] } = await jobWithApplicants("t5.test", 2);
    await a.req("PUT", "/me/notification-prefs", { prefs: [{ type: "application_expired", inApp: true, email: false, push: true }] });
    await ctx.sql`UPDATE applications SET expires_at = now() - interval '1 hour' WHERE id = ANY(${[a.applicationId, b.applicationId]}::uuid[])`;
    await sweepApplications(ctx.sql);
    expect((await ctx.sql`SELECT user_id FROM timed_emails`).map((r) => r.user_id)).toEqual([b.id]);
    expect(await sendTimedEmails(ctx.sql, new Date(Date.now() + 8 * DAY))).toBe(0);
    expect(await outbox(b.email, "%expired after 30 days%")).toBe(0);
  });

  it("keeps an email whose sending failed for the next run, and gives up after a day of hourly tries", async () => {
    const { people: [a] } = await jobWithApplicants("t6.test", 1);
    await ctx.sql`INSERT INTO timed_emails (user_id, subject, body) VALUES (${a.id}, 'Retry me', 'x')`;
    config.resendApiKey = "test";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("limit", { status: 429 }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (let i = 0; i < 26; i++) expect(await sendTimedEmails(ctx.sql)).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(24);
    } finally { config.resendApiKey = ""; fetchMock.mockRestore(); log.mockRestore(); }
  });
});
