import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../src/config.js";
import { alertDayStart, sendJobAlerts } from "../src/lib/job-alerts.js";
import { ids, readyProfile, setup, signup, validJob, verifiedCompany, type Client } from "./helpers.js";

const DAY = 86_400_000;
let ctx: Awaited<ReturnType<typeof setup>>;
let I: Awaited<ReturnType<typeof ids>>;
let recruiter: Client;
let companyId: string;
/** 10 AM India time on the first alert day after the test starts, so every job published by the test is in the past. */
let morning: Date;
beforeAll(async () => {
  ctx = await setup();
  I = await ids(ctx.sql);
  const c = await verifiedCompany(ctx.app, ctx.sql, "acme.test");
  recruiter = c.owner;
  companyId = c.companyId;
  await ctx.sql`UPDATE users SET adult_confirmed_at = NULL WHERE id = ${recruiter.id}`; // not part of these tests
  morning = new Date(alertDayStart(new Date()).getTime() + DAY + 2 * 3_600_000);
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const max = config.jobAlertsDailyMax;
beforeEach(async () => {
  await ctx.sql`UPDATE jobs SET status = 'deleted'`;
  await ctx.sql`UPDATE users SET adult_confirmed_at = NULL`; // members of earlier tests get no more alerts
  await ctx.sql`DELETE FROM job_alerts`;
});
afterEach(() => { config.jobAlertsDailyMax = max; config.resendApiKey = ""; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const seeker = async (over: { role?: number; loc?: number; name?: string } = {}) => {
  const m = await signup(ctx.app, ctx.sql, { name: over.name ?? "Asha Seeker" });
  await readyProfile(m, over.role ?? I.role);
  await m.req("PATCH", "/me/profile", { locationId: over.loc ?? I.loc });
  return m;
};
const publish = async (over: Record<string, unknown> = {}, at?: Date) => {
  const j = await recruiter.req("POST", `/companies/${companyId}/jobs`, validJob(I.role, I.loc, over));
  expect((await recruiter.req("POST", `/jobs/${j.body.id}/publish`)).status).toBe(200);
  if (at) await ctx.sql`UPDATE jobs SET published_at = ${at} WHERE id = ${j.body.id}`;
  return j.body.id as string;
};
const alerts = (to: string) => ctx.sql<{ subject: string; body: string }[]>`SELECT subject, body FROM dev_outbox WHERE to_email = ${to} AND body LIKE '%Stop job alerts%' ORDER BY id`;
const locId = async (name: string) => (await ctx.sql`SELECT id FROM locations WHERE name = ${name}`)[0].id as number;

describe("Job alerts by email (JA1-JA7)", () => {
  it("emails only jobs that match both the role and the city, with links to them", async () => {
    const m = await seeker();
    const hit = await publish({ title: "Payments Backend Engineer" });
    await publish({ title: "Wrong Role", roleId: I.role2 });
    await publish({ title: "Wrong City", locationIds: [I.loc2] });
    expect((await sendJobAlerts(ctx.sql, morning)).emailed).toBe(1);
    const [mail, ...rest] = await alerts(m.email);
    expect(rest).toHaveLength(0);
    expect(mail.subject).toBe("1 new Backend Engineer job for you");
    for (const s of ["Hi Asha Seeker", "Payments Backend Engineer\nACME", "Bengaluru · Hybrid · 2-6 years", `${config.webOrigin}/jobs/${hit}`]) expect(mail.body).toContain(s);
    expect(mail.body).not.toMatch(/Wrong/);
    const bell = (await m.req("GET", "/notifications")).body.find((n: any) => n.type === "job_alerts");
    expect(bell).toMatchObject({ link: `/jobs/${hit}` });
  });

  it("includes remote jobs in the member's country, but not on-site jobs in other cities", async () => {
    const m = await seeker();
    await publish({ title: "India Remote", locationIds: [await locId("Remote (India)")], workMode: "onsite" });
    await publish({ title: "Pune Remote", locationIds: [I.loc2], workMode: "remote" });
    await publish({ title: "Pune Office", locationIds: [I.loc2] });
    await publish({ title: "London Remote", locationIds: [await locId("London")], workMode: "remote" });
    await sendJobAlerts(ctx.sql, morning);
    const [mail] = await alerts(m.email);
    expect(mail.subject).toMatch(/^2 new/);
    expect(mail.body).toContain("India Remote");
    expect(mail.body).toContain("Pune Remote");
  });

  it("also uses Open to work roles and cities, only while it is on", async () => {
    const m = await seeker();
    await m.req("PUT", "/me/open-to-work", { openToWork: true, roleIds: [I.role2], locationIds: [I.loc2] });
    await publish({ title: "Pune Frontend", roleId: I.role2, locationIds: [I.loc2] });
    await sendJobAlerts(ctx.sql, morning);
    expect((await alerts(m.email))[0].body).toContain("Pune Frontend");
    await ctx.sql`UPDATE employee_profiles SET open_to_work = false WHERE user_id = ${m.id}`;
    await publish({ title: "Pune Frontend 2", roleId: I.role2, locationIds: [I.loc2] }, morning);
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + DAY));
    expect(await alerts(m.email)).toHaveLength(1);
  });

  it("sends at most one email a day, never repeats a job, and sends nothing without new jobs", async () => {
    const m = await seeker();
    await publish({ title: "First Job" });
    await Promise.all([sendJobAlerts(ctx.sql, morning), sendJobAlerts(ctx.sql, morning)]); // two processes at once
    await publish({ title: "Second Job" }, new Date(morning.getTime() + 3_600_000));
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + 2 * 3_600_000));
    expect(await alerts(m.email)).toHaveLength(1);
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + DAY));
    let mails = await alerts(m.email);
    expect(mails).toHaveLength(2);
    expect(mails[1].body).toContain("Second Job");
    expect(mails[1].body).not.toContain("First Job");
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + 2 * DAY));
    mails = await alerts(m.email);
    expect(mails).toHaveLength(2);
  });

  it("does not send at night India time", async () => {
    const m = await seeker();
    await publish();
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + 13 * 3_600_000)); // 11 PM
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + 21 * 3_600_000)); // 7 AM
    expect(await alerts(m.email)).toHaveLength(0);
  });

  it("lists 10 jobs and counts the rest; jobs older than a week are not sent as new", async () => {
    const m = await seeker();
    for (let i = 0; i < 12; i++) await publish({ title: `Job number ${i}` });
    await publish({ title: "Old Job" }, new Date(morning.getTime() - 8 * DAY));
    await sendJobAlerts(ctx.sql, morning);
    const [mail] = await alerts(m.email);
    expect(mail.subject).toBe("12 new Backend Engineer jobs for you");
    expect(mail.body.match(/Job number/g)).toHaveLength(10);
    expect(mail.body).toContain("And 2 more. Search Backend Engineer jobs in Bengaluru: ");
    expect(mail.body).not.toContain("Old Job");
  });

  it("leaves out jobs already applied for and companies the member blocked", async () => {
    const applied = await seeker();
    const blocker = await seeker();
    const id = await publish();
    await ctx.sql`INSERT INTO applications (job_id, user_id, profile_snapshot, expires_at) VALUES (${id}, ${applied.id}, '{}', now() + interval '30 days')`;
    await ctx.sql`INSERT INTO blocks (blocker_user_id, blocked_type, blocked_id, kind) VALUES (${blocker.id}, 'company', ${companyId}, 'block')`;
    expect((await sendJobAlerts(ctx.sql, morning)).emailed).toBe(0);
  });

  it("skips unverified emails, suspended accounts, admins and people who have not confirmed 18", async () => {
    const [a, b, c, d] = [await seeker(), await seeker(), await seeker(), await seeker()];
    await publish();
    await ctx.sql`UPDATE users SET email_verified_at = NULL WHERE id = ${a.id}`;
    await ctx.sql`UPDATE users SET status = 'suspended' WHERE id = ${b.id}`;
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${c.id}`;
    await ctx.sql`UPDATE users SET adult_confirmed_at = NULL WHERE id = ${d.id}`;
    expect((await sendJobAlerts(ctx.sql, morning)).checked).toBe(0);
  });

  it("stops at the daily total, and those left out come first the next day", async () => {
    config.jobAlertsDailyMax = 1;
    const [a, b] = [await seeker(), await seeker()];
    await publish();
    await sendJobAlerts(ctx.sql, morning);
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + 3_600_000));
    expect([(await alerts(a.email)).length, (await alerts(b.email)).length]).toEqual([1, 0]);
    await publish({}, new Date(morning.getTime() + 3_600_000));
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + DAY));
    expect([(await alerts(a.email)).length, (await alerts(b.email)).length]).toEqual([1, 1]);
  });

  it("stops after 3 failed sends in a row and includes the same jobs the next day", async () => {
    const members = [await seeker(), await seeker(), await seeker(), await seeker()];
    const id = await publish();
    config.resendApiKey = "re_test";
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response("daily limit", { status: 429 })));
    expect(await sendJobAlerts(ctx.sql, morning)).toMatchObject({ checked: 3, emailed: 0, failed: 3, stopped: true });
    const ok = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", ok);
    expect((await sendJobAlerts(ctx.sql, new Date(morning.getTime() + DAY))).emailed).toBe(members.length);
    const body = JSON.parse(ok.mock.calls[0][1].body as string);
    expect(body.text).toContain(id);
    expect(body.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("escapes job titles in the HTML email", async () => {
    await seeker({ name: "A <b>" });
    await publish({ title: "<script>x</script> Engineer" });
    config.resendApiKey = "re_test";
    const f = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    await sendJobAlerts(ctx.sql, morning);
    const { html } = JSON.parse(f.mock.calls[0][1].body as string);
    expect(html).not.toMatch(/<script>|A <b>/);
  });

  it("can be stopped from the email without signing in, and turned on and off on the Jobs page", async () => {
    const m = await seeker();
    await publish();
    await sendJobAlerts(ctx.sql, morning);
    const token = (await alerts(m.email))[0].body.match(/job-alerts\/stop\?token=([\w-]+)/)![1];
    const r = await ctx.app.inject({ method: "POST", url: `/job-alerts/unsubscribe?token=${token}`, headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "List-Unsubscribe=One-Click" });
    expect(r.statusCode).toBe(200);
    expect((await m.req("GET", "/me/job-alerts")).body).toMatchObject({ email: false, missing: [], roles: [{ name: "Backend Engineer" }], locations: [{ name: "Bengaluru" }] });
    await publish({}, morning);
    await sendJobAlerts(ctx.sql, new Date(morning.getTime() + DAY));
    expect(await alerts(m.email)).toHaveLength(1);
    expect((await m.req("PUT", "/me/job-alerts", { email: true })).status).toBe(200);
    expect((await m.req("GET", "/me/notification-prefs")).body.find((p: any) => p.type === "job_alerts").email).toBe(true);
    expect((await ctx.app.inject({ method: "POST", url: "/job-alerts/unsubscribe?token=00000000-0000-4000-8000-000000000000" })).statusCode).toBe(404);
  });

  it("says what is missing for someone without a role or city", async () => {
    const m = await signup(ctx.app, ctx.sql);
    expect((await m.req("GET", "/me/job-alerts")).body).toMatchObject({ email: true, missing: ["role", "location"] });
  });
});
