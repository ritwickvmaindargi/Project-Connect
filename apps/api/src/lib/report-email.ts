import type { REPORT_TARGETS } from "@connect/shared";
import { config } from "../config.js";
import type { Db } from "../db/index.js";
import { sendEmail } from "./mailer.js";

const EXCERPT = 1000;
const LABEL: Record<(typeof REPORT_TARGETS)[number], string> = { user: "profile", company: "company", job: "job", post: "post", comment: "comment", message: "message" };

const quote = (s: string) => s.split("\n").map((l) => `> ${l}`).join("\n");

/** What was reported: who it belongs to, its text, and where to see it. */
async function describe(db: Db, type: (typeof REPORT_TARGETS)[number], id: string): Promise<{ owner?: string; text?: string; path?: string }> {
  if (type === "post") {
    const [p] = await db`SELECT coalesce(co.name, ap.name) AS owner, left(concat_ws(E'\n\n', p.title, p.body), ${EXCERPT}) AS text
      FROM posts p JOIN employee_profiles ap ON ap.user_id = p.author_user_id LEFT JOIN companies co ON co.id = p.author_company_id WHERE p.id = ${id}`;
    return { owner: p?.owner, text: p?.text, path: `/posts/${id}` };
  }
  if (type === "comment") {
    const [c] = await db`SELECT ap.name AS owner, left(c.body, ${EXCERPT}) AS text, c.post_id
      FROM comments c JOIN employee_profiles ap ON ap.user_id = c.author_user_id WHERE c.id = ${id}`;
    return { owner: c?.owner, text: c?.text, path: c && `/posts/${c.post_id}` };
  }
  if (type === "message") {
    // Chats are private: the text stays in the console and is never put in an email.
    const [m] = await db`SELECT sp.name AS owner FROM messages m JOIN employee_profiles sp ON sp.user_id = m.sender_id WHERE m.id = ${id}`;
    return { owner: m?.owner };
  }
  if (type === "job") {
    const [j] = await db`SELECT title FROM jobs WHERE id = ${id}`;
    return { text: j?.title, path: `/jobs/${id}` };
  }
  if (type === "company") {
    const [c] = await db`SELECT name FROM companies WHERE id = ${id}`;
    return { text: c?.name, path: `/companies/${id}` };
  }
  const [u] = await db`SELECT name FROM employee_profiles WHERE user_id = ${id}`;
  return { text: u?.name, path: `/people/${id}` };
}

/**
 * RE1-RE3: emails a new report to REPORTS_EMAIL. Only the first open report on an item sends one, so many people
 * reporting the same post cannot flood the inbox or use up the daily email allowance that sign-up links need.
 */
export async function emailReport(db: Db, reportId: string) {
  if (!config.reportsEmail) return;
  const [r] = await db`SELECT r.*, rp.name AS reporter_name,
      EXISTS (SELECT 1 FROM reports o WHERE o.target_type = r.target_type AND o.target_id = r.target_id AND o.status = 'open' AND o.id <> r.id) AS already_open
    FROM reports r JOIN employee_profiles rp ON rp.user_id = r.reporter_id WHERE r.id = ${reportId}`;
  if (!r || r.already_open) return;
  const type = r.target_type as (typeof REPORT_TARGETS)[number];
  const t = await describe(db, type, r.target_id);
  const lines = [
    `${r.reporter_name} reported a ${LABEL[type]}${t.owner ? ` by ${t.owner}` : ""}.`,
    `Reason: ${r.reason}`,
    r.details && `What they said:\n${quote(r.details)}`,
    t.text && `Reported ${LABEL[type]}:\n${quote(t.text)}`,
    type === "message" && "The message is private, so its text is shown only in the admin console.",
    t.path && `See it: ${config.webOrigin}${t.path}`,
    `Remove or dismiss it: ${config.webOrigin}/admin?tab=reports`,
    `If more people report this ${LABEL[type]} before you decide, you will not get another email. All reports are listed in the console.`,
  ];
  await sendEmail(db, config.reportsEmail, `Reported ${LABEL[type]}: ${r.reason}`, lines.filter(Boolean).join("\n\n"));
}

/** RE4: emails REPORTS_EMAIL when enough readers flag a post as off-topic for it to leave its topic. */
export async function emailOffTopic(db: Db, postId: string, topic: string) {
  if (!config.reportsEmail) return;
  const t = await describe(db, "post", postId);
  await sendEmail(db, config.reportsEmail, "Post flagged as off-topic", [
    `Readers said a post by ${t.owner} is not about ${topic}. It no longer shows when people browse that topic.`,
    t.text && `Flagged post:\n${quote(t.text)}`,
    `See it: ${config.webOrigin}${t.path}`,
    `Put it back or confirm: ${config.webOrigin}/admin?tab=offtopic`,
  ].filter(Boolean).join("\n\n"));
}
