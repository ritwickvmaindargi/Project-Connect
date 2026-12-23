import { LABELS } from "@connect/shared";
import { config } from "../config.js";
import type { Db, Sql } from "../db/index.js";
import type { EmailExtras } from "./mailer.js";
import { defaultPref, notify } from "./notify.js";

/**
 * Job alerts (23 Dec, Ritwick): once a day, a member gets one email with the new jobs that match their role and city.
 * No new matching jobs means no email. DECISIONS JA1-JA7.
 */

/** Jobs listed in one email; the rest are counted, with a link to search. */
export const JOBS_PER_ALERT = 10;
/** A first alert, or one after a long gap, looks back this far, so old jobs are not sent as new. */
const LOOK_BACK_DAYS = 7;
/** Jobs published in the last moments wait for the next alert, so one still being saved is never skipped. */
const SETTLE_MS = 2 * 60_000;
/** Stop a run after this many failed sends in a row: the mail service is down or its limit is reached. */
const MAX_FAILURES = 3;

// The alert day starts at 8 AM India time and emails go out until 9 PM.
const DAY_START_UTC_MS = 2.5 * 3_600_000;
const SEND_WINDOW_MS = 13 * 3_600_000;
const DAY_MS = 86_400_000;
export const alertDayStart = (now: Date) => new Date(Math.floor((now.getTime() - DAY_START_UTC_MS) / DAY_MS) * DAY_MS + DAY_START_UTC_MS);

export interface AlertTarget {
  roles: { id: number; name: string }[];
  locations: { id: number; name: string; country: string }[];
}

/** JA1: the role and city on the profile, plus the Open to work roles and cities while that is on. */
export async function alertTarget(db: Db, userId: string): Promise<AlertTarget> {
  const [p] = await db`SELECT primary_role_id, location_id, open_to_work, otw_role_ids, otw_location_ids FROM employee_profiles WHERE user_id = ${userId}`;
  if (!p) return { roles: [], locations: [] };
  const roleIds = [p.primary_role_id, ...(p.open_to_work ? p.otw_role_ids : [])].filter(Boolean);
  const locationIds = [p.location_id, ...(p.open_to_work ? p.otw_location_ids : [])].filter(Boolean);
  // The profile's own role and city come first.
  const roles = await db<AlertTarget["roles"]>`SELECT id, name FROM roles WHERE id = ANY(${roleIds}::int[]) ORDER BY array_position(${roleIds}::int[], id)`;
  const locations = await db<AlertTarget["locations"]>`SELECT id, name, country FROM locations WHERE id = ANY(${locationIds}::int[]) ORDER BY array_position(${locationIds}::int[], id)`;
  return { roles: [...roles], locations: [...locations] };
}

export interface MatchedJob {
  id: string;
  title: string;
  employer: string;
  exp_min: number;
  exp_max: number;
  work_mode: keyof typeof LABELS.workMode;
  locations: string[];
  total: number;
}

/** Open jobs published after `since` that match, newest first. `total` on each row counts all matches. */
export async function matchingJobs(db: Db, userId: string, t: AlertTarget, since: Date, until: Date): Promise<MatchedJob[]> {
  if (!t.roles.length || !t.locations.length) return [];
  const roleNames = [...new Set(t.roles.map((r) => r.name))]; // the same role name can exist in several industries
  const locationIds = t.locations.map((l) => l.id);
  const countries = [...new Set(t.locations.map((l) => l.country))].filter((c) => c !== "ZZ"); // ZZ: "Remote (Europe)" and similar
  return db<MatchedJob[]>`
    SELECT j.id, j.title, coalesce(j.employer_name, c.name) AS employer, j.exp_min, j.exp_max, j.work_mode, count(*) OVER()::int AS total,
      (SELECT array_agg(l.name ORDER BY (l.id = ANY(${locationIds}::int[])) DESC, l.name) FROM job_locations jl JOIN locations l ON l.id = jl.location_id WHERE jl.job_id = j.id) AS locations
    FROM jobs j JOIN companies c ON c.id = j.company_id JOIN roles r ON r.id = j.role_id
    WHERE j.status = 'open' AND c.status = 'active' AND c.verification_status = 'verified'
      AND j.published_at > ${since} AND j.published_at <= ${until}
      AND r.name = ANY(${roleNames})
      AND EXISTS (SELECT 1 FROM job_locations jl JOIN locations l ON l.id = jl.location_id WHERE jl.job_id = j.id AND (
        l.id = ANY(${locationIds}::int[]) OR l.name = 'Remote (Worldwide)'
        OR (l.country = ANY(${countries}::text[]) AND (j.work_mode = 'remote' OR l.name LIKE 'Remote (%'))))
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${userId} AND b.blocked_type = 'company' AND b.blocked_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id AND a.user_id = ${userId})
      AND NOT EXISTS (SELECT 1 FROM job_apply_clicks k WHERE k.job_id = j.id AND k.user_id = ${userId})
    ORDER BY j.published_at DESC, j.id LIMIT ${JOBS_PER_ALERT}`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const list = (names: string[]) => (names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(" and "));

/** The alert email, as plain text and HTML. Titles and employer names come from outside, so the HTML escapes everything. */
export function alertEmail(name: string, t: AlertTarget, jobs: MatchedJob[], token: string): EmailExtras & { subject: string; text: string } {
  const total = jobs[0].total;
  const roles = [...new Set(t.roles.map((r) => r.name))];
  const cities = t.locations.map((l) => l.name);
  const noun = total === 1 ? "job" : "jobs";
  const subject = roles.length === 1 ? `${total} new ${roles[0]} ${noun} for you` : `${total} new ${noun} for you on Cohort`;
  const intro = `${total === 1 ? "This new job matches" : "These new jobs match"} your role and city: ${list(roles)}, ${list(cities)}.`;
  const web = config.webOrigin;
  const stop = `${web}/job-alerts/stop?token=${token}`;
  const search = `${web}/jobs?locationId=${t.locations[0].id}&roleId=${t.roles[0].id}&sort=newest`;
  const searchLabel = `Search ${t.roles[0].name} jobs in ${t.locations[0].name}`;
  const more = total > jobs.length ? `And ${total - jobs.length} more. ${searchLabel}` : searchLabel;
  const facts = (j: MatchedJob) => `${list(j.locations)} · ${LABELS.workMode[j.work_mode]} · ${j.exp_min}-${j.exp_max} years`;
  const why = "You get this at most once a day, and only when there are new jobs.";

  const text = [
    `Hi ${name},`, intro,
    ...jobs.map((j) => `${j.title}\n${j.employer}\n${facts(j)}\n${web}/jobs/${j.id}`),
    `${more}: ${search}`,
    `${why}\nChange your role or city: ${web}/me?edit=1\nStop job alerts: ${stop}`,
  ].join("\n\n");

  const link = "color:#115e59";
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px 12px;background:#f5f7f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dfe5e5;border-radius:8px;padding:24px">
<p style="margin:0 0 16px;font-size:20px;font-weight:bold;color:#0f766e">Cohort</p>
<p style="margin:0 0 8px;font-size:15px">Hi ${esc(name)},</p>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">${esc(intro)}</p>
${jobs.map((j) => `<div style="padding:14px 0;border-top:1px solid #dfe5e5">
<a href="${web}/jobs/${j.id}" style="${link};font-size:16px;font-weight:bold;text-decoration:none">${esc(j.title)}</a>
<div style="margin-top:4px;font-size:14px">${esc(j.employer)}</div>
<div style="margin-top:2px;font-size:13px;color:#5b6770">${esc(facts(j))}</div></div>`).join("\n")}
<p style="margin:8px 0 0;font-size:14px"><a href="${esc(search)}" style="${link}">${esc(more)}</a></p>
</div>
<p style="max-width:560px;margin:16px auto 0;font-size:12px;line-height:1.6;color:#5b6770;text-align:center">${why}<br>
<a href="${web}/me?edit=1" style="${link}">Change your role or city</a> · <a href="${stop}" style="${link}">Stop job alerts</a></p>
</body></html>`;

  // Lets Gmail, Outlook and others show their own Unsubscribe button (RFC 8058).
  const headers = { "List-Unsubscribe": `<${web}/api/job-alerts/unsubscribe?token=${token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
  return { subject, text, html, headers };
}

/**
 * Sends today's alerts to members not checked yet today. Safe to call often and from two processes: each member is claimed
 * for the day first. Members left out by the daily total come first the next day.
 */
export async function sendJobAlerts(sql: Sql, now = new Date(), pauseMs = 0) {
  const result = { checked: 0, emailed: 0, failed: 0, stopped: false };
  const day = alertDayStart(now);
  if (now.getTime() - day.getTime() > SEND_WINDOW_MS) return result;
  const def = defaultPref("job_alerts");
  const members = await sql<{ id: string; name: string; email_on: boolean; covered_until: Date | null }[]>`
    SELECT u.id, p.name, coalesce(np.email, ${def.email}) AS email_on, a.covered_until
    FROM users u JOIN employee_profiles p ON p.user_id = u.id
    LEFT JOIN notification_prefs np ON np.user_id = u.id AND np.type = 'job_alerts'
    LEFT JOIN job_alerts a ON a.user_id = u.id
    WHERE u.status = 'active' AND u.platform_role = 'user' AND u.email_verified_at IS NOT NULL AND u.adult_confirmed_at IS NOT NULL
      AND (coalesce(np.email, ${def.email}) OR coalesce(np.in_app, ${def.inApp}))
      AND (a.last_checked_at IS NULL OR a.last_checked_at < ${day})
    ORDER BY a.last_email_at NULLS FIRST, u.created_at`;
  if (!members.length) return result;
  let emailsToday = (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM job_alerts WHERE last_email_at >= ${day}`)[0].n;
  const until = new Date(now.getTime() - SETTLE_MS);
  let failuresInARow = 0;

  for (const m of members) {
    if (m.email_on && emailsToday >= config.jobAlertsDailyMax) continue;
    const [claim] = await sql<{ unsubscribe_token: string }[]>`
      INSERT INTO job_alerts (user_id, last_checked_at) VALUES (${m.id}, ${now})
      ON CONFLICT (user_id) DO UPDATE SET last_checked_at = ${now} WHERE job_alerts.last_checked_at IS NULL OR job_alerts.last_checked_at < ${day}
      RETURNING unsubscribe_token`;
    if (!claim) continue;
    result.checked++;
    const target = await alertTarget(sql, m.id);
    const since = new Date(Math.max(m.covered_until?.getTime() ?? 0, now.getTime() - LOOK_BACK_DAYS * DAY_MS));
    const jobs = await matchingJobs(sql, m.id, target, since, until);
    if (!jobs.length) continue;

    const email = alertEmail(m.name, target, jobs, claim.unsubscribe_token);
    const total = jobs[0].total;
    const sent = await notify(sql, [m.id], "job_alerts", {
      text: `${total} new ${total === 1 ? "job matches" : "jobs match"} your role and city: ${list(jobs.map((j) => `${j.title} at ${j.employer}`))}`,
      link: total === 1 ? `/jobs/${jobs[0].id}` : `/jobs?locationId=${target.locations[0].id}&roleId=${target.roles[0].id}&sort=newest`,
    }, email);
    if (!sent) {
      // The day is used up, but covered_until stays, so tomorrow's alert includes these jobs.
      result.failed++;
      if (++failuresInARow >= MAX_FAILURES) { result.stopped = true; break; }
      continue;
    }
    failuresInARow = 0;
    await sql`UPDATE job_alerts SET covered_until = ${until} ${m.email_on ? sql`, last_email_at = ${now}` : sql``} WHERE user_id = ${m.id}`;
    if (m.email_on) {
      emailsToday++;
      result.emailed++;
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    }
  }
  return result;
}

/**
 * Runs the alerts inside the API process, like the job import (the free host runs no separate worker). The API sleeps between
 * hourly pings, so alerts go out the first time it is awake after 8 AM India time. JOB_ALERTS=off turns this off.
 */
export function startJobAlertTimer(sql: Sql, log: (o: object) => void = (o) => console.log(JSON.stringify(o))) {
  let running = false;
  let nextAt = 0; // once today's run is done, leave the database asleep until tomorrow
  const tick = async () => {
    const now = new Date();
    if (running || now.getTime() < nextAt) return;
    running = true;
    try {
      const r = await sendJobAlerts(sql, now, 600); // stays under the mail service's requests-per-second limit
      if (r.checked) log({ msg: "job alerts", ...r });
      nextAt = r.stopped ? now.getTime() + 3_600_000 : alertDayStart(now).getTime() + DAY_MS;
    } catch (e) {
      console.error("job alerts failed", e);
      nextAt = now.getTime() + 3_600_000;
    } finally {
      running = false;
    }
  };
  // After the job import has had a few minutes, so jobs found on this wake-up are included.
  setTimeout(tick, 5 * 60_000).unref();
  setInterval(tick, 10 * 60_000).unref();
}
