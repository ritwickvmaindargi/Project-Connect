import type { CelebrationKind, NotificationType } from "@connect/shared";
import { config } from "../config.js";
import type { Db } from "../db/index.js";
import { sendEmail, type EmailExtras } from "./mailer.js";

type Payload = Record<string, unknown> & { text: string; link?: string; celebrate?: CelebrationKind };

/** Events that send email by default (others are in-app only unless the user opts in). */
const EMAIL_DEFAULT: Partial<Record<NotificationType, boolean>> = {
  employment_approval_requested: true,
  employment_approved: true,
  employment_rejected: true,
  employment_corrected: true,
  employment_not_verified: true,
  employment_reminder: true,
  exit_requested: true,
  exit_recorded: true,
  exit_corrected: true,
  application_received: true,
  application_status_changed: true,
  application_expiring: true,
  application_expired: true,
  job_finalized: true,
  job_deleted: true,
  company_role_granted: true,
  company_verified: true,
  moderation_outcome: true,
  interview_invite: true,
  interview_invite_answered: true,
  job_alerts: true,
  referral_requested: true,
  referral_answered: true,
  referral_hired: true,
};

export function defaultPref(type: NotificationType) {
  return { inApp: true, email: EMAIL_DEFAULT[type] ?? false, push: true };
}

/**
 * NOT-01/02: create in-app notifications and send emails according to each user's per-event preferences.
 * Push delivery is recorded as a preference only until the mobile apps ship.
 * `email` replaces the default email text. Returns false when an email could not be sent.
 */
export async function notify(db: Db, userIds: string[], type: NotificationType, payload: Payload, email?: EmailExtras & { subject: string; text: string }): Promise<boolean> {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return true;
  let sent = true;
  const rows = await db<{ id: string; email: string; status: string; in_app: boolean | null; email_pref: boolean | null }[]>`
    SELECT u.id, u.email, u.status, p.in_app, p.email AS email_pref
    FROM users u LEFT JOIN notification_prefs p ON p.user_id = u.id AND p.type = ${type}
    WHERE u.id = ANY(${ids}::uuid[])`;
  const def = defaultPref(type);
  for (const r of rows) {
    if (r.status !== "active") continue;
    if (r.in_app ?? def.inApp) {
      await db`INSERT INTO notifications (user_id, type, payload) VALUES (${r.id}, ${type}, ${db.json(payload as any)})`;
    }
    if (r.email_pref ?? def.email) {
      if (email) {
        const { subject, text, ...extras } = email;
        sent = (await sendEmail(db, r.email, subject, text, extras)) && sent;
        continue;
      }
      const link = payload.link ? `\n\nOpen: ${config.webOrigin}${payload.link}` : "";
      sent = (await sendEmail(db, r.email, payload.text.slice(0, 120), `${payload.text}${link}\n\nYou can change email preferences in Settings.`)) && sent;
    }
  }
  return sent;
}

/** Members of a company with at least the given role (owner > admin > recruiter). */
export async function companyStaff(db: Db, companyId: string, minRole: "admin" | "recruiter") {
  const roles = minRole === "admin" ? ["owner", "admin"] : ["owner", "admin", "recruiter"];
  const rows = await db<{ user_id: string }[]>`SELECT user_id FROM company_members WHERE company_id = ${companyId} AND role = ANY(${roles})`;
  return rows.map((r) => r.user_id);
}
