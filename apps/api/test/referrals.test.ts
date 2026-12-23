import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expireReferrals } from "../src/lib/referrals.js";
import { addMember, type Client, ids, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

const DAY = 86_400_000;
let ctx: Awaited<ReturnType<typeof setup>>;
let I: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => { ctx = await setup(); I = await ids(ctx.sql); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const notes = async (c: Client, type: string) => (await c.req("GET", "/notifications")).body.filter((n: any) => n.type === type);
const follow = (a: Client, b: Client) => a.req("POST", "/follows", { targetType: "user", targetId: b.id });

async function employee(owner: Client, companyId: string, name: string, approve = true) {
  const c = await signup(ctx.app, ctx.sql, { name });
  const e = await c.req("POST", "/me/employment", { companyId, title: "Senior Engineer", employmentType: "full_time", startDate: "2022-01-01", isCurrent: true });
  if (approve) await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" });
  return c;
}
async function openJob(owner: Client, companyId: string, over: Record<string, unknown> = {}) {
  const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(I.role, I.loc, over));
  expect((await owner.req("POST", `/jobs/${j.body.id}/publish`)).status).toBe(200);
  return j.body.id as string;
}
async function seeker(name: string, ...following: Client[]) {
  const c = await signup(ctx.app, ctx.sql, { name, fresher: true });
  await readyProfile(c, I.role, true);
  for (const f of following) await follow(c, f);
  return c;
}

describe("referrals from verified colleagues (23 Dec)", () => {
  it("only people I follow with a verified current job there can be asked", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "refone.test");
    const rahul = await employee(owner, companyId, "Rahul Verified");
    const unverified = await employee(owner, companyId, "Uma Unverified", false);
    const notFollowed = await employee(owner, companyId, "Nia Notfollowed");
    const blocker = await employee(owner, companyId, "Bo Blocker");
    const jobId = await openJob(owner, companyId);
    const priya = await seeker("Priya Seeker", rahul, unverified, blocker);
    await ctx.sql`INSERT INTO blocks (blocker_user_id, blocked_type, blocked_id, kind) VALUES (${blocker.id}, 'user', ${priya.id}, 'block')`;

    const g = (await priya.req("GET", `/jobs/${jobId}/referrals`)).body;
    expect(g.people.map((p: any) => p.name)).toEqual(["Rahul Verified"]);
    expect(g).toMatchObject({ canAsk: true, company: { id: companyId } });
    for (const p of [unverified, notFollowed, blocker]) expect((await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: p.id })).status).toBe(403);
    // Someone who already works there has nobody to ask.
    await follow(notFollowed, rahul);
    expect((await notFollowed.req("GET", `/jobs/${jobId}/referrals`)).body.people).toEqual([]);
    expect((await notFollowed.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rahul.id })).status).toBe(403);
    // An older under-18 account must confirm its age, as for applying.
    await ctx.sql`UPDATE users SET adult_confirmed_at = NULL WHERE id = ${priya.id}`;
    expect((await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rahul.id })).body.error.code).toBe("age_18_required");
  });

  it("ask, accept, apply: the recruiter sees who referred them; the referrer hears only about a hire", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "reftwo.test");
    const rahul = await employee(owner, companyId, "Rahul Referrer");
    const sam = await employee(owner, companyId, "Sam Second");
    const jobId = await openJob(owner, companyId);
    const priya = await seeker("Priya Applicant", rahul, sam);

    const ask = await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rahul.id, message: "We worked on billing together." });
    expect(ask.status).toBe(201);
    expect((await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: sam.id })).status).toBe(409); // one at a time
    expect((await notes(rahul, "referral_requested"))[0].text).toMatch(/Priya Applicant asked you to refer them for Backend Engineer/);
    expect((await rahul.req("GET", "/me/referrals")).body.requestsToMe[0]).toMatchObject({ message: "We worked on billing together.", person: { id: priya.id } });

    expect((await sam.req("POST", `/referrals/${ask.body.id}/answer`, { accept: true })).status).toBe(404); // not theirs
    expect((await priya.req("POST", `/referrals/${ask.body.id}/answer`, { accept: true })).status).toBe(404);
    expect((await rahul.req("POST", `/referrals/${ask.body.id}/answer`, { accept: true, note: "I worked with Priya for 2 years." })).status).toBe(200);
    expect((await rahul.req("POST", `/referrals/${ask.body.id}/answer`, { accept: false })).status).toBe(409);
    const answered = await notes(priya, "referral_answered");
    expect(answered[0]).toMatchObject({ link: `/jobs/${jobId}` });
    expect(answered[0].text).toMatch(/Apply now/);
    // Nothing is sent to the company until Priya applies.
    expect(await notes(owner, "application_received")).toHaveLength(0);

    const app = await priya.req("POST", `/jobs/${jobId}/apply`, {});
    expect(app.status).toBe(201);
    expect((await notes(owner, "application_received"))[0].text).toBe("Priya Applicant applied for Backend Engineer, referred by Rahul Referrer, a verified employee.");
    const referral = { by: { id: rahul.id, name: "Rahul Referrer", title: "Senior Engineer" }, note: "I worked with Priya for 2 years." };
    expect((await owner.req("GET", `/jobs/${jobId}/applications`)).body.items[0].referral).toMatchObject(referral);
    expect((await owner.req("GET", `/applications/${app.body.id}`)).body.referral).toMatchObject(referral);
    expect((await priya.req("GET", "/me/applications")).body[0].referral).toMatchObject(referral);

    expect((await owner.req("POST", `/applications/${app.body.id}/status`, { status: "interview" })).status).toBe(200);
    expect(await notes(rahul, "referral_hired")).toHaveLength(0);
    expect(Object.keys((await rahul.req("GET", "/me/referrals")).body.referredByMe[0]).sort()).toEqual(["answeredAt", "company", "createdAt", "expiresAt", "id", "job", "message", "note", "person"]); // no application or its status
    expect((await owner.req("POST", `/applications/${app.body.id}/status`, { status: "hired" })).status).toBe(200);
    expect((await notes(rahul, "referral_hired"))[0].text).toMatch(/Priya Applicant, who you referred, was hired/);
  });

  it("a referral accepted after applying is added to the application", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "refthree.test");
    const rahul = await employee(owner, companyId, "Rahul Late");
    const jobId = await openJob(owner, companyId);
    const priya = await seeker("Priya Early", rahul);
    const ask = await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rahul.id });
    const app = await priya.req("POST", `/jobs/${jobId}/apply`, {});
    expect((await owner.req("GET", `/applications/${app.body.id}`)).body.referral).toBeNull();
    await rahul.req("POST", `/referrals/${ask.body.id}/answer`, { accept: true });
    expect((await owner.req("GET", `/applications/${app.body.id}`)).body.referral.by.name).toBe("Rahul Late");
    expect((await notes(owner, "application_received"))[0].text).toMatch(/now referred by Rahul Late/);
    expect((await notes(priya, "referral_answered"))[0].text).toMatch(/now sees it on your application/);
  });

  it("a referrer who has left the company no longer counts", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "reffour.test");
    const rahul = await employee(owner, companyId, "Rahul Leaver");
    const jobId = await openJob(owner, companyId);
    const jobId2 = await openJob(owner, companyId, { title: "Second Engineer" });
    const priya = await seeker("Priya Slow", rahul);
    const ask = await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rahul.id });
    const ask2 = await priya.req("POST", `/jobs/${jobId2}/referrals`, { referrerId: rahul.id });
    await rahul.req("POST", `/referrals/${ask.body.id}/answer`, { accept: true });
    await ctx.sql`UPDATE employment_entries SET is_current = false, end_date = current_date, exit_status = 'verified' WHERE user_id = ${rahul.id}`;
    expect((await rahul.req("POST", `/referrals/${ask2.body.id}/answer`, { accept: true })).status).toBe(403);
    const app = await priya.req("POST", `/jobs/${jobId}/apply`, {});
    expect((await owner.req("GET", `/applications/${app.body.id}`)).body.referral).toBeNull();
  });

  it("a decline and 7 days of silence read the same; then someone else can be asked", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "reffive.test");
    const [a, b, c] = [await employee(owner, companyId, "Ann First"), await employee(owner, companyId, "Ben Second"), await employee(owner, companyId, "Cat Third")];
    const jobId = await openJob(owner, companyId);
    const priya = await seeker("Priya Patient", a, b, c);
    const one = await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: a.id });
    await a.req("POST", `/referrals/${one.body.id}/answer`, { accept: false });
    expect((await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: a.id })).status).toBe(409); // not the same person twice
    expect((await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: b.id })).status).toBe(201);
    expect(await expireReferrals(ctx.sql, new Date(Date.now() + 6.9 * DAY))).toBe(0);
    expect(await expireReferrals(ctx.sql, new Date(Date.now() + 7.1 * DAY))).toBeGreaterThanOrEqual(1);
    const texts = (await notes(priya, "referral_answered")).map((n: any) => n.text.replace(/^(Ann First|Ben Second)/, "X"));
    expect(texts).toHaveLength(2);
    expect(texts[0]).toBe(texts[1]);
    expect(texts[0]).toMatch(/isn't available to refer you/);
    const g = (await priya.req("GET", `/jobs/${jobId}/referrals`)).body;
    expect(g.mine.map((m: any) => m.status)).toEqual(["unavailable", "unavailable"]);
    expect(g.people.map((p: any) => p.name)).toEqual(["Cat Third"]);
    // Withdrawing leaves room to ask again.
    const three = await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: c.id });
    expect((await c.req("DELETE", `/referrals/${three.body.id}`)).status).toBe(404);
    expect((await priya.req("DELETE", `/referrals/${three.body.id}`)).status).toBe(200);
    expect((await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: c.id })).status).toBe(201);
  });

  it("5 requests a day", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "refsix.test");
    const rahul = await employee(owner, companyId, "Rahul Busy");
    const priya = await seeker("Priya Keen", rahul);
    for (let i = 0; i < 6; i++) {
      const jobId = await openJob(owner, companyId, { title: `Engineer ${i}` });
      expect((await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rahul.id })).status).toBe(i < 5 ? 201 : 429);
    }
  });

  it("listed jobs: matched by employer name, they can message each other, and the requester keeps a record", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "refseven.test"); // named REFSEVEN
    const rahul = await employee(owner, companyId, "Rahul Listed");
    const admin = await signup(ctx.app, ctx.sql, { name: "Admin" });
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    const { hiringType, ...base } = validJob(I.role, I.loc) as any;
    const mk = async (employerName: string) => {
      const j = await admin.req("POST", "/admin/platform-jobs", { ...base, employerName, applyUrl: "https://careers.example.org/1" });
      if ((await ctx.sql`SELECT status FROM jobs WHERE id = ${j.body.id}`)[0].status === "draft") await admin.req("POST", `/admin/platform-jobs/${j.body.id}/publish`);
      await ctx.sql`UPDATE jobs SET status = 'open' WHERE id = ${j.body.id}`;
      return j.body.id as string;
    };
    const jobId = await mk("Refseven ");
    const other = await mk("Some Other Employer");
    const priya = await seeker("Priya Listed", rahul);
    expect((await priya.req("GET", `/jobs/${other}/referrals`)).body).toMatchObject({ company: null, people: [], canAsk: false });
    const ask = await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rahul.id });
    expect(ask.status).toBe(201);
    expect((await priya.req("POST", `/messages/with/${rahul.id}`, { body: "Hi" })).status).toBe(403); // Rahul does not follow back yet
    expect((await priya.req("PUT", `/referrals/${ask.body.id}/mark`, { referred: true })).status).toBe(404); // not accepted yet
    await rahul.req("POST", `/referrals/${ask.body.id}/answer`, { accept: true });
    expect((await notes(priya, "referral_answered"))[0]).toMatchObject({ link: `/messages/${rahul.id}` });
    expect((await priya.req("POST", `/messages/with/${rahul.id}`, { body: "Thank you! What do you need from me?" })).status).toBe(201);
    expect((await priya.req("PUT", `/referrals/${ask.body.id}/mark`, { referred: true })).status).toBe(200);
    expect((await priya.req("GET", "/me/referrals")).body.mine[0].markedReferredAt).toBeTruthy();
    expect((await admin.req("GET", "/me/referrals")).status).toBe(403);
  });

  it("a recruiter on the hiring team can also be the referrer, and deleting an account removes its referrals", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "refeight.test");
    const rec = await signup(ctx.app, ctx.sql, { name: "Rita Recruiter" });
    await addMember(ctx.app, ctx.sql, owner, companyId, "refeight.test", rec, "recruiter");
    const jobId = await openJob(owner, companyId);
    const priya = await seeker("Priya Gone", rec);
    const ask = await priya.req("POST", `/jobs/${jobId}/referrals`, { referrerId: rec.id });
    await rec.req("POST", `/referrals/${ask.body.id}/answer`, { accept: true });
    expect((await priya.req("POST", `/jobs/${jobId}/apply`, {})).status).toBe(201);
    expect((await priya.req("GET", "/me/export")).body.referrals).toHaveLength(1);
    expect((await priya.req("DELETE", "/me")).status).toBe(200);
    expect(await ctx.sql`SELECT 1 FROM referrals WHERE requester_id = ${priya.id}`).toHaveLength(0);
  });
});
