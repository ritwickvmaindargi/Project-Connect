/**
 * Removes the sample data that `seed --demo` put on the live site (21 Dec, DECISIONS LV1-LV4): the 7 demo
 * accounts, Acme Software and Globex Marketing, their jobs, posts, chats and recommendations, the 3 sample jobs
 * listed by the platform and the 2 "(sample)" courses. Real accounts and everything they made stay.
 *
 * It runs once, from the normal (non-demo) seed, and only after a real platform admin has set a password, so the
 * site is never left without an admin who can log in. Anything real that a demo account created (a company, a listed job) is handed
 * to that admin instead of being deleted. Success is recorded in schema_migrations so it never runs again.
 */
import type { Sql } from "./index.js";
import { config } from "../config.js";
import { newToken, sha256 } from "../lib/crypto.js";
import { sendEmail } from "../lib/mailer.js";

export const DEMO_EMAILS = [
  "admin@connect.local", "owner@acme.test", "recruiter@acme.test", "asha@example.com",
  "fresher@example.com", "arjun@example.com", "meera@example.com",
];
export const DEMO_DOMAINS = ["acme.test", "globex.test"];
export const DEMO_COURSES = ["Kubernetes essentials (sample)", "Digital marketing foundations (sample)"];
/** The 3 sample listed jobs all apply on https://example.com/careers/<slug>. */
const DEMO_LISTED_APPLY = "https://example.com/careers/%";
export const DEMO_REMOVED_MARK = "demo-data-removed";

/**
 * Makes sure the live site has its real Platform Admin (DECISIONS LV5). Creates the account without a password and
 * emails a link to set one (valid 7 days; "Forgot password" on the login page sends a fresh one). An existing
 * account with that email is made Platform Admin. Returns what it did.
 */
export async function ensurePlatformAdmin(sql: Sql, email = config.platformAdminEmail): Promise<"none" | "exists" | "promoted" | "created"> {
  email = email.trim().toLowerCase();
  if (!email) return "none";
  // The first admin address (thatriwick+admin@) was never used: Resend suppressed its email. Drop it while it has no password.
  await sql`DELETE FROM users WHERE email = 'thatriwick+admin@gmail.com' AND email <> ${email} AND password_hash IS NULL`;
  // 21 Dec: the address was misspelt (thatriwick, no second t), which made an existing member account admin. Undo that.
  const wrong = await sql`UPDATE users SET platform_role = 'user' WHERE email = 'thatriwick@gmail.com' AND email <> ${email} AND platform_role = 'admin' RETURNING id`;
  for (const w of wrong) await sql`INSERT INTO audit_log (actor_id, action, target_type, target_id, before, after)
    VALUES (NULL, 'admin.platform_role', 'user', ${w.id}, ${sql.json({ role: "admin" })}, ${sql.json({ role: "user" })})`;
  const [u] = await sql<{ id: string; platform_role: string }[]>`SELECT id, platform_role FROM users WHERE email = ${email}`;
  if (u) {
    if (u.platform_role === "admin") return "exists";
    await sql`UPDATE users SET platform_role = 'admin' WHERE id = ${u.id}`;
    await sql`INSERT INTO audit_log (actor_id, action, target_type, target_id, before, after)
      VALUES (NULL, 'admin.platform_role', 'user', ${u.id}, ${sql.json({ role: u.platform_role })}, ${sql.json({ role: "admin" })})`;
    return "promoted";
  }
  const token = newToken();
  await sql.begin(async (tx) => {
    const [n] = await tx<{ id: string }[]>`
      INSERT INTO users (email, password_hash, email_verified_at, terms_accepted_at, age_confirmed_at, adult_confirmed_at, platform_role)
      VALUES (${email}, NULL, now(), now(), now(), now(), 'admin') RETURNING id`;
    await tx`INSERT INTO employee_profiles (user_id, name, career_stage) VALUES (${n.id}, ${`${config.platformName} Admin`}, 'working')`;
    await tx`INSERT INTO one_time_codes (user_id, purpose, code_hash, expires_at) VALUES (${n.id}, 'reset_password', ${sha256(token)}, now() + interval '7 days')`;
    await tx`INSERT INTO audit_log (actor_id, action, target_type, target_id, after) VALUES (NULL, 'admin.created', 'user', ${n.id}, ${sql.json({ email, role: "admin" })})`;
  });
  await sendEmail(sql, email, `Set your ${config.platformName} admin password`,
    `Your ${config.platformName} admin console account is ready.\n\nLogin email: ${email}\n\nSet your password here:\n${config.webOrigin}/reset-password?token=${token}\n\nThis link works for 7 days. After that, use "Forgot password" on the login page.`);
  return "created";
}

export type RemoveResult = { ran: false; reason: string } | { ran: true; admin: string; counts: Record<string, number> };

export async function removeDemoData(sql: Sql): Promise<RemoveResult> {
  if ((await sql`SELECT 1 FROM schema_migrations WHERE name = ${DEMO_REMOVED_MARK}`).length) return { ran: false, reason: "already removed" };
  const [admin] = await sql<{ id: string; email: string }[]>`
    SELECT id, email FROM users WHERE platform_role = 'admin' AND status = 'active' AND password_hash IS NOT NULL AND email <> ALL(${DEMO_EMAILS})
    ORDER BY created_at LIMIT 1`;
  if (!admin) return { ran: false, reason: "no real platform admin with a password yet, so the demo admin login is kept" };

  const counts: Record<string, number> = {};
  await sql.begin(async (tx) => {
    const ids = async (q: Promise<{ id: string }[]>) => (await q).map((r) => r.id);
    const users = await ids(tx`SELECT id FROM users WHERE email = ANY(${DEMO_EMAILS})`);
    const companies = await ids(tx`SELECT id FROM companies WHERE domain = ANY(${DEMO_DOMAINS}) AND NOT is_platform`);
    const jobs = await ids(tx`SELECT j.id FROM jobs j JOIN companies c ON c.id = j.company_id
      WHERE j.company_id = ANY(${companies}) OR (c.is_platform AND j.apply_url LIKE ${DEMO_LISTED_APPLY})`);
    const courses = await ids(tx`SELECT id FROM courses WHERE title = ANY(${DEMO_COURSES})`);
    const posts = await ids(tx`SELECT id FROM posts WHERE author_user_id = ANY(${users}) OR author_company_id = ANY(${companies})`);
    const comments = await ids(tx`SELECT id FROM comments WHERE author_user_id = ANY(${users}) OR post_id = ANY(${posts})`);
    const gone = [...users, ...companies, ...jobs, ...courses, ...posts, ...comments];
    counts.accounts = users.length;
    counts.companies = companies.length;
    counts.jobs = jobs.length;
    counts.courses = courses.length;
    counts.posts = posts.length;

    // Real things a demo account created or decided stay, handed to the real admin or unlinked.
    counts.handedOver = (await tx`UPDATE companies SET created_by = ${admin.id} WHERE created_by = ANY(${users}) AND NOT (id = ANY(${companies}))`).count
      + (await tx`UPDATE jobs SET created_by = ${admin.id} WHERE created_by = ANY(${users}) AND NOT (id = ANY(${jobs}))`).count;
    await tx`UPDATE company_members SET added_by = NULL WHERE added_by = ANY(${users})`;
    await tx`UPDATE employment_entries SET decided_by = NULL WHERE decided_by = ANY(${users})`;
    await tx`UPDATE application_status_history SET changed_by = NULL WHERE changed_by = ANY(${users})`;
    await tx`UPDATE reports SET resolved_by = NULL WHERE resolved_by = ANY(${users})`;

    // Links without a foreign key: follows, likes, reports and notifications that point at demo things.
    await tx`DELETE FROM follows WHERE target_id = ANY(${[...users, ...companies]})`;
    await tx`DELETE FROM reactions WHERE target_id = ANY(${[...posts, ...comments]})`;
    await tx`DELETE FROM reports WHERE reporter_id = ANY(${users}) OR target_id = ANY(${gone})`;
    if (gone.length) await tx`DELETE FROM notifications WHERE payload::text ~ ${gone.join("|")}`;

    // Rows that block deleting demo jobs and companies (no cascade on these keys).
    await tx`DELETE FROM applications WHERE job_id = ANY(${jobs})`;
    await tx`DELETE FROM recommendations WHERE company_id = ANY(${companies})`;
    await tx`DELETE FROM recommendation_requests WHERE company_id = ANY(${companies})`;
    await tx`DELETE FROM employment_entries WHERE company_id = ANY(${companies})`;

    await tx`DELETE FROM jobs WHERE id = ANY(${jobs})`;
    await tx`DELETE FROM courses WHERE id = ANY(${courses})`;
    await tx`DELETE FROM companies WHERE id = ANY(${companies})`;
    // Cascades to their profiles, posts, comments, likes, follows, chats, certifications and sessions.
    await tx`DELETE FROM users WHERE id = ANY(${users})`;
    await tx`INSERT INTO schema_migrations (name) VALUES (${DEMO_REMOVED_MARK})`;
  });
  return { ran: true, admin: admin.email, counts };
}
