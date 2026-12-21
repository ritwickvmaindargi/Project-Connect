/**
 * Removes the sample data that `seed --demo` put on the live site (21 Dec, DECISIONS LV1-LV4): the 7 demo
 * accounts, Acme Software and Globex Marketing, their jobs, posts, chats and recommendations, the 3 sample jobs
 * listed by the platform and the 2 "(sample)" courses. Real accounts and everything they made stay.
 *
 * It runs once, from the normal (non-demo) seed, and only after a real platform admin exists, so the site is
 * never left without an admin. Anything real that a demo account created (a company, a listed job) is handed
 * to that admin instead of being deleted. Success is recorded in schema_migrations so it never runs again.
 */
import type { Sql } from "./index.js";

export const DEMO_EMAILS = [
  "admin@connect.local", "owner@acme.test", "recruiter@acme.test", "asha@example.com",
  "fresher@example.com", "arjun@example.com", "meera@example.com",
];
export const DEMO_DOMAINS = ["acme.test", "globex.test"];
export const DEMO_COURSES = ["Kubernetes essentials (sample)", "Digital marketing foundations (sample)"];
/** The 3 sample listed jobs all apply on https://example.com/careers/<slug>. */
const DEMO_LISTED_APPLY = "https://example.com/careers/%";
export const DEMO_REMOVED_MARK = "demo-data-removed";

export type RemoveResult = { ran: false; reason: string } | { ran: true; admin: string; counts: Record<string, number> };

export async function removeDemoData(sql: Sql): Promise<RemoveResult> {
  if ((await sql`SELECT 1 FROM schema_migrations WHERE name = ${DEMO_REMOVED_MARK}`).length) return { ran: false, reason: "already removed" };
  const [admin] = await sql<{ id: string; email: string }[]>`
    SELECT id, email FROM users WHERE platform_role = 'admin' AND status = 'active' AND email <> ALL(${DEMO_EMAILS}) ORDER BY created_at LIMIT 1`;
  if (!admin) return { ran: false, reason: "no real platform admin yet, so the demo admin login is kept" };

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
