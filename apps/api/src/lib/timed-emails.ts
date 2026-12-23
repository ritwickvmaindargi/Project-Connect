import { config } from "../config.js";
import type { Sql } from "../db/index.js";
import { sendEmail } from "./mailer.js";

const DAY_MS = 864e5;
const KEEP_DAYS = 7; // an older reminder is no longer useful; the in-app notification stays
const MAX_ATTEMPTS = 24; // about a day of hourly runs, long enough for the mail plan's daily limit to reset

/**
 * Sends emails queued by the timed tasks (see notifyQueued), oldest first, at most `timedEmailsDailyMax` in any 24 hours.
 * Each row is claimed before sending, so two processes never send the same email. `pauseMs` keeps under the mail
 * service's requests-per-second limit.
 */
export async function sendTimedEmails(sql: Sql, now = new Date(), pauseMs = 0) {
  await sql`DELETE FROM timed_emails WHERE created_at < ${new Date(now.getTime() - KEEP_DAYS * DAY_MS)}`;
  const [{ n: sentToday }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM timed_emails WHERE sent_at > ${new Date(now.getTime() - DAY_MS)}`;
  let sent = 0;
  while (sentToday + sent < config.timedEmailsDailyMax) {
    const [m] = await sql<{ id: number; email: string; status: string; subject: string; body: string }[]>`
      UPDATE timed_emails t SET sent_at = ${now}, attempts = t.attempts + 1 FROM users u
      WHERE u.id = t.user_id AND t.id = (
        SELECT id FROM timed_emails WHERE sent_at IS NULL AND attempts < ${MAX_ATTEMPTS} ORDER BY attempts, id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING t.id, u.email, u.status, t.subject, t.body`;
    if (!m) break;
    if (m.status !== "active") {
      await sql`DELETE FROM timed_emails WHERE id = ${m.id}`;
      continue;
    }
    if (!(await sendEmail(sql, m.email, m.subject, m.body))) {
      // The mail service is down or its limit is reached: try again on the next run.
      await sql`UPDATE timed_emails SET sent_at = NULL WHERE id = ${m.id}`;
      break;
    }
    sent++;
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  return sent;
}
