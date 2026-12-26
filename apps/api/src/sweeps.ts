/**
 * Time-based transitions (BRD s.10 background jobs). Each sweep is idempotent and takes `now`
 * so tests can move the clock. The live API runs them itself (startSweepTimer); the separate worker is for hosts with Redis.
 * A row is changed only if it is still due at that moment, so a recruiter's answer given meanwhile wins and two processes
 * running at once (as during a deploy) never notify twice.
 */
import { LIMITS } from "@connect/shared";
import type { Sql } from "./db/index.js";
import { closeApplications } from "./modules/jobs.js";
import { entryAuditView } from "./lib/employment.js";
import { audit } from "./lib/audit.js";
import { endCompanyRoles } from "./lib/employment.js";
import { sendTimedEmails } from "./lib/timed-emails.js";
import { companyStaff, notifyQueued } from "./lib/notify.js";
import { expireReferrals } from "./lib/referrals.js";

const days = (n: number) => n * 864e5;
const ACTIVE = ["applied", "viewed", "shortlisted", "interview"];

/** VER-04: reminders on day 7, then "Not verified by company" on day 14, for join and exit requests. */
export async function sweepEmployment(sql: Sql, now = new Date()) {
  const remindBefore = new Date(now.getTime() - days(LIMITS.approvalReminderDay));
  const timeoutBefore = new Date(now.getTime() - days(LIMITS.approvalTimeoutDays));
  let n = 0;

  const toRemind = await sql`SELECT e.*, c.name AS company_name, p.name AS person FROM employment_entries e JOIN companies c ON c.id = e.company_id
    JOIN employee_profiles p ON p.user_id = e.user_id
    WHERE e.status = 'pending' AND e.reminder_sent_at IS NULL AND e.requested_at <= ${remindBefore} AND e.requested_at > ${timeoutBefore}`;
  for (const e of toRemind) {
    await sql.begin(async (tx) => {
      const [due] = await tx`UPDATE employment_entries SET reminder_sent_at = ${now} WHERE id = ${e.id} AND status = 'pending' AND reminder_sent_at IS NULL RETURNING id`;
      if (!due) return;
      await notifyQueued(tx, await companyStaff(tx, e.company_id, "admin"), "employment_reminder", {
        text: `Reminder: ${e.person} is waiting for approval of ${e.title}. Unanswered entries show as Not verified by company after ${LIMITS.approvalTimeoutDays} days.`,
        link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    n++;
  }

  const timedOut = await sql`SELECT e.*, c.name AS company_name FROM employment_entries e JOIN companies c ON c.id = e.company_id
    WHERE e.status = 'pending' AND e.requested_at <= ${timeoutBefore}`;
  for (const e of timedOut) {
    await sql.begin(async (tx) => {
      const [after] = await tx`UPDATE employment_entries SET status = 'not_verified', proposed_title = NULL, proposed_start_date = NULL, updated_at = ${now}
                               WHERE id = ${e.id} AND status = 'pending' AND requested_at <= ${timeoutBefore} RETURNING *`;
      if (!after) return;
      await audit(tx, null, "entry.timeout", "employment_entry", e.id, entryAuditView(e), entryAuditView(after));
      await notifyQueued(tx, [e.user_id], "employment_not_verified", {
        text: `${e.company_name} did not respond in ${LIMITS.approvalTimeoutDays} days. Your entry shows as Not verified by company; they can still approve it later.`, link: "/me", entryId: e.id,
      });
      await notifyQueued(tx, await companyStaff(tx, e.company_id, "admin"), "employment_reminder", {
        text: `An entry for ${e.title} now shows as Not verified by company. You can still approve it.`, link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    n++;
  }

  const exitRemind = await sql`SELECT e.*, p.name AS person FROM employment_entries e JOIN employee_profiles p ON p.user_id = e.user_id
    WHERE e.exit_status = 'requested' AND e.exit_reminder_sent_at IS NULL AND e.exit_requested_at <= ${remindBefore} AND e.exit_requested_at > ${timeoutBefore}`;
  for (const e of exitRemind) {
    await sql.begin(async (tx) => {
      const [due] = await tx`UPDATE employment_entries SET exit_reminder_sent_at = ${now} WHERE id = ${e.id} AND exit_status = 'requested' AND exit_reminder_sent_at IS NULL RETURNING id`;
      if (!due) return;
      await notifyQueued(tx, await companyStaff(tx, e.company_id, "admin"), "employment_reminder", {
        text: `Reminder: ${e.person} is waiting for approval of their exit on ${e.exit_end_date}.`, link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    n++;
  }
  const exitTimedOut = await sql`SELECT e.*, c.name AS company_name FROM employment_entries e JOIN companies c ON c.id = e.company_id
    WHERE e.exit_status = 'requested' AND e.exit_requested_at <= ${timeoutBefore}`;
  for (const e of exitTimedOut) {
    await sql.begin(async (tx) => {
      const [after] = await tx`UPDATE employment_entries SET exit_status = 'not_verified', is_current = false, end_date = exit_end_date, exit_proposed_date = NULL, updated_at = ${now}
                               WHERE id = ${e.id} AND exit_status = 'requested' AND exit_requested_at <= ${timeoutBefore} RETURNING *`;
      if (!after) return;
      await audit(tx, null, "exit.timeout", "employment_entry", e.id, entryAuditView(e), entryAuditView(after));
      await endCompanyRoles(tx, e.user_id, e.company_id);
      await notifyQueued(tx, [e.user_id], "employment_not_verified", {
        text: `${e.company_name} did not respond to your exit request. It shows as Ended, not verified by company.`, link: "/me", entryId: e.id,
      });
    });
    n++;
  }
  return n;
}

/** APP-03: warn on day 23, expire on day 30. */
export async function sweepApplications(sql: Sql, now = new Date()) {
  let n = 0;
  const warnAt = new Date(now.getTime() + days(LIMITS.applicationExpiryDays - LIMITS.applicationWarnDay));
  const warn = await sql`SELECT a.id, a.user_id, a.job_id, a.expires_at, j.title, c.name AS company_name FROM applications a JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id
    WHERE a.status = ANY(${ACTIVE}) AND a.expiry_warned_at IS NULL AND a.expires_at <= ${warnAt} AND a.expires_at > ${now}`;
  for (const a of warn) {
    await sql.begin(async (tx) => {
      const [due] = await tx`UPDATE applications SET expiry_warned_at = ${now}
        WHERE id = ${a.id} AND status = ANY(${ACTIVE}) AND expiry_warned_at IS NULL AND expires_at <= ${warnAt} RETURNING id`;
      if (!due) return;
      await notifyQueued(tx, [a.user_id], "application_expiring", {
        text: `Your application for ${a.title} at ${a.company_name} will expire on ${a.expires_at.toISOString().slice(0, 10)} if the company does not move it forward.`,
        link: `/jobs/${a.job_id}`, applicationId: a.id,
      });
    });
    n++;
  }
  const expired = await sql`SELECT a.id, a.user_id, a.job_id, j.title, j.status AS job_status, c.name AS company_name FROM applications a JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id
    WHERE a.status = ANY(${ACTIVE}) AND a.expires_at <= ${now}`;
  for (const a of expired) {
    await sql.begin(async (tx) => {
      const [due] = await tx`UPDATE applications SET status = 'expired', updated_at = ${now}
        WHERE id = ${a.id} AND status = ANY(${ACTIVE}) AND expires_at <= ${now} RETURNING id`;
      if (!due) return;
      await tx`INSERT INTO application_status_history (application_id, status, changed_at) VALUES (${a.id}, 'expired', ${now})`;
      await notifyQueued(tx, [a.user_id], "application_expired", {
        text: `Your application for ${a.title} at ${a.company_name} expired after ${LIMITS.applicationExpiryDays} days without a decision.${a.job_status === "open" ? " You can apply again while the job is open." : ""}`,
        link: `/jobs/${a.job_id}`, applicationId: a.id,
      });
    });
    n++;
  }
  return n;
}

/** A1 / JOB-09: open jobs close 60 days after publishing unless renewed. */
export async function sweepJobs(sql: Sql, now = new Date()) {
  const jobs = await sql`SELECT j.id, j.title, j.company_id, c.name AS company_name FROM jobs j JOIN companies c ON c.id = j.company_id
    WHERE j.status = 'open' AND j.expires_at <= ${now}`;
  for (const j of jobs) {
    await sql.begin(async (tx) => {
      const [due] = await tx`UPDATE jobs SET status = 'auto_closed', updated_at = ${now} WHERE id = ${j.id} AND status = 'open' AND expires_at <= ${now} RETURNING id`;
      if (!due) return;
      await audit(tx, null, "job.auto_close", "job", j.id, { status: "open" }, { status: "auto_closed" });
      await closeApplications(tx, j.id, "position_finalized", null, `The job "${j.title}" at ${j.company_name} has closed.`, "job_finalized", notifyQueued);
      await notifyQueued(tx, await companyStaff(tx, j.company_id, "recruiter"), "job_finalized", {
        text: `"${j.title}" closed automatically after ${LIMITS.jobAutoCloseDays} days. Renew it to reopen.`, link: `/companies/${j.company_id}/manage/jobs/${j.id}`, jobId: j.id,
      });
    });
  }
  return jobs.length;
}

/** Q1: photos uploaded for a post that was never published are removed after a day. */
export async function sweepMedia(sql: Sql, now = new Date()) {
  const r = await sql`DELETE FROM media WHERE NOT attached AND created_at < ${new Date(now.getTime() - days(1))}`;
  return r.count;
}

/** PV5: visits to profiles are deleted after 90 days, as the privacy policy says. */
export async function sweepProfileViews(sql: Sql, now = new Date()) {
  const r = await sql`DELETE FROM profile_views WHERE viewed_at < ${new Date(now.getTime() - days(LIMITS.profileViewDays))}`;
  return r.count;
}

export async function runAllSweeps(sql: Sql, now = new Date(), mailPauseMs = 0) {
  return {
    media: await sweepMedia(sql, now),
    profileViews: await sweepProfileViews(sql, now),
    employment: await sweepEmployment(sql, now),
    applications: await sweepApplications(sql, now),
    jobs: await sweepJobs(sql, now),
    referrals: await expireReferrals(sql, now),
    emails: await sendTimedEmails(sql, now, mailPauseMs), // last, so it includes what the sweeps above queued
  };
}

/** Under the mail service's limit of 2 requests a second. */
export const MAIL_PAUSE_MS = 600;

/**
 * Runs the sweeps inside the API process: the free host has no separate worker. It sleeps between hourly pings, so they run
 * shortly after each wake-up (when starting has woken the database anyway) and then hourly. SWEEPS=off turns this off.
 */
export function startSweepTimer(sql: Sql, log: (o: object) => void = (o) => console.log(JSON.stringify(o))) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      log({ msg: "sweeps", ...(await runAllSweeps(sql, new Date(), MAIL_PAUSE_MS)) });
    } catch (e) {
      console.error("sweeps failed", e);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 90_000).unref();
  setInterval(tick, 3_600_000).unref();
}
