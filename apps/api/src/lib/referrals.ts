import { LIMITS } from "@connect/shared";
import type { Db, Sql } from "../db/index.js";
import { companyStaff, notify } from "./notify.js";

/**
 * Referrals from verified colleagues (23 Dec 2026, Ritwick). Rules (DECISIONS RF1-RF10):
 *  - A member asks someone they follow who has a verified current job at the hiring company.
 *  - Jobs taken on Cohort: an accepted referral is attached to the member's application, and recruiters see it.
 *  - Listed jobs (apply on the employer's site): the two message each other and the referrer uses their company's own process.
 */

/** SQL condition: entry `e` is a current job the company has verified. */
export const isVerifiedCurrent = (db: Db) => db`e.status = 'verified' AND e.is_current AND e.exit_status NOT IN ('verified','not_verified')`;

/** SQL condition: no block either way between `me` and the person in the given column. */
const notBlocked = (db: Db, me: string, column: string) => db`NOT EXISTS (SELECT 1 FROM blocks b WHERE b.kind = 'block' AND b.blocked_type = 'user'
  AND ((b.blocker_user_id = ${me} AND b.blocked_id = ${db(column)}) OR (b.blocker_user_id = ${db(column)} AND b.blocked_id = ${me})))`;

/** Serialises everything that changes one person's referrals, so asking, answering and applying cannot cross. */
export const lockReferrals = (tx: Db, requesterId: string) => tx`SELECT pg_advisory_xact_lock(hashtext(${`referral:${requesterId}`}))`;

/**
 * Verified companies whose employees can refer for a job: the hiring company; the tagged client when an agency hires
 * for a client; for a listed job, the company on Cohort with the employer's name. Empty when there is none.
 */
export async function referralCompanies(db: Db, job: any): Promise<{ id: string; name: string }[]> {
  const active = db`status = 'active' AND verification_status = 'verified' AND NOT is_platform`;
  if (job.is_platform) {
    if (!job.employer_name) return [];
    return db<{ id: string; name: string }[]>`SELECT id, name FROM companies WHERE ${active} AND lower(btrim(name)) = lower(btrim(${job.employer_name}))`;
  }
  const id = job.hiring_type === "on_behalf_of_client" ? job.client_company_id : job.company_id;
  if (!id) return [];
  return db<{ id: string; name: string }[]>`SELECT id, name FROM companies WHERE ${active} AND id = ${id}`;
}

/** People with a verified current job at one of the companies whom `me` follows, optionally only one person. */
export async function possibleReferrers(db: Db, me: string, companyIds: string[], onlyId?: string) {
  if (!companyIds.length) return [];
  return db<{ id: string; name: string; headline: string | null; avatarUrl: string | null; title: string; companyId: string }[]>`
    SELECT * FROM (
      SELECT DISTINCT ON (p.user_id) p.user_id AS id, p.name, p.headline, p.avatar_url AS "avatarUrl", e.title, e.company_id AS "companyId"
      FROM employment_entries e JOIN employee_profiles p ON p.user_id = e.user_id
      JOIN users u ON u.id = e.user_id AND u.status = 'active' AND u.platform_role = 'user'
      JOIN follows f ON f.follower_user_id = ${me} AND f.target_type = 'user' AND f.target_id = e.user_id
      WHERE e.company_id = ANY(${companyIds}::uuid[]) AND ${isVerifiedCurrent(db)} AND e.user_id <> ${me}
        ${onlyId ? db`AND e.user_id = ${onlyId}` : db``} AND ${notBlocked(db, me, "e.user_id")}
      ORDER BY p.user_id, e.start_date DESC) x
    ORDER BY name LIMIT 100`;
}

/** True when the referrer can still vouch: active, still verified at that company, and no block between the two. */
export async function canStillRefer(db: Db, r: { referrer_id: string; requester_id: string; company_id: string }) {
  const [ok] = await db`SELECT 1 FROM employment_entries e JOIN users u ON u.id = e.user_id AND u.status = 'active'
    WHERE e.user_id = ${r.referrer_id} AND e.company_id = ${r.company_id} AND ${isVerifiedCurrent(db)} AND ${notBlocked(db, r.requester_id, "e.user_id")}`;
  return !!ok;
}

/** The accepted referral to attach when someone applies, if the referrer can still vouch for them. */
export async function referralForApply(tx: Db, userId: string, jobId: string) {
  await lockReferrals(tx, userId);
  const [r] = await tx<any[]>`SELECT r.*, p.name AS referrer_name FROM referrals r JOIN employee_profiles p ON p.user_id = r.referrer_id
    WHERE r.job_id = ${jobId} AND r.requester_id = ${userId} AND r.status = 'accepted'`;
  return r && (await canStillRefer(tx, r)) ? (r as { id: string; referrer_name: string }) : null;
}

/** An accepted referral for someone who has already applied: attach it to the active application and tell the recruiters. */
export async function attachToApplication(tx: Db, r: { id: string; job_id: string; requester_id: string }, names: { requester: string; referrer: string }) {
  const [a] = await tx`UPDATE applications SET referral_id = ${r.id}, updated_at = now()
    WHERE job_id = ${r.job_id} AND user_id = ${r.requester_id} AND status IN ('applied','viewed','shortlisted','interview') RETURNING id`;
  if (!a) return false;
  const [j] = await tx`SELECT title, company_id FROM jobs WHERE id = ${r.job_id}`;
  await notify(tx, await companyStaff(tx, j.company_id, "recruiter"), "application_received", {
    text: `${names.requester}'s application for ${j.title} is now referred by ${names.referrer}, a verified employee.`,
    link: `/companies/${j.company_id}/manage/applications/${a.id}`, applicationId: a.id, jobId: r.job_id,
  });
  return true;
}

/** The referral shown with an application (to the applicant and the hiring team), keyed by application id. */
export async function applicationReferrals(db: Db, applicationIds: string[]) {
  if (!applicationIds.length) return new Map<string, any>();
  const rows = await db`
    SELECT a.id AS application_id, r.note, r.answered_at, r.referrer_id, p.name, c.name AS company_name,
      (SELECT e.title FROM employment_entries e WHERE e.user_id = r.referrer_id AND e.company_id = r.company_id AND e.status = 'verified'
         ORDER BY e.is_current DESC, e.start_date DESC LIMIT 1) AS title
    FROM applications a JOIN referrals r ON r.id = a.referral_id JOIN employee_profiles p ON p.user_id = r.referrer_id JOIN companies c ON c.id = r.company_id
    WHERE a.id = ANY(${applicationIds}::uuid[])`;
  return new Map<string, any>(rows.map((r) => [r.application_id, {
    by: { id: r.referrer_id, name: r.name, title: r.title }, company: r.company_name, note: r.note, at: r.answered_at,
  }]));
}

/** The referrer hears only when the person is hired; every other result stays private to the applicant. */
export async function notifyReferrerOfHire(db: Db, applicationId: string, job: { id: string; title: string; company_name: string }) {
  const [r] = await db`SELECT r.referrer_id, p.name FROM applications a JOIN referrals r ON r.id = a.referral_id
    JOIN employee_profiles p ON p.user_id = a.user_id WHERE a.id = ${applicationId}`;
  if (!r) return;
  await notify(db, [r.referrer_id], "referral_hired", {
    text: `Good news: ${r.name}, who you referred, was hired as ${job.title} at ${job.company_name}.`, link: "/referrals?tab=for-me",
  });
}

/** Same words after a decline and after no reply, so nobody has to explain themselves. */
export const notAvailableText = (referrer: string, title: string) =>
  `${referrer} isn't available to refer you for ${title} right now. You can still apply, or ask someone else.`;

/** Requests nobody answered in LIMITS.referralExpiryDays days lapse, and the person who asked is told. */
export async function expireReferrals(sql: Sql, now = new Date()) {
  const due = await sql`SELECT r.id, r.job_id, r.requester_id, j.title, j.status AS job_status, p.name AS referrer FROM referrals r
    JOIN jobs j ON j.id = r.job_id JOIN employee_profiles p ON p.user_id = r.referrer_id WHERE r.status = 'pending' AND r.expires_at <= ${now}`;
  let n = 0;
  for (const r of due) {
    await sql.begin(async (tx) => {
      const done = await tx`UPDATE referrals SET status = 'expired', answered_at = ${now} WHERE id = ${r.id} AND status = 'pending'`;
      if (!done.count) return;
      n++;
      // A closed job needs no "ask someone else".
      if (r.job_status === "open") {
        await notify(tx, [r.requester_id], "referral_answered", { text: notAvailableText(r.referrer, r.title), link: `/jobs/${r.job_id}`, jobId: r.job_id });
      }
    });
  }
  return n;
}

/**
 * Runs expireReferrals inside the API process, because the live host has no separate worker. It touches the database
 * only when a request is due, or once a day (Neon's free plan bills awake time).
 */
export function startReferralTimer(sql: Sql) {
  let running = false;
  let dueAt = 0;
  const tick = async () => {
    if (running || Date.now() < dueAt) return;
    running = true;
    try {
      await expireReferrals(sql);
      const [r] = await sql<{ at: Date | null }[]>`SELECT min(expires_at) AS at FROM referrals WHERE status = 'pending'`;
      dueAt = Math.min(r?.at?.getTime() ?? Infinity, Date.now() + 86_400_000);
    } catch (e) {
      console.error("referral expiry failed", e);
      dueAt = Date.now() + 3_600_000;
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 10 * 60_000).unref();
}

export const referralExpiry = `${LIMITS.referralExpiryDays} days`;
