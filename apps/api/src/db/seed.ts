/**
 * Seeds taxonomy lists (always) and, with --demo, a small data set for trying the app locally:
 *   admin@connect.local, owner@acme.test, recruiter@acme.test, asha@example.com (all with password "password1234")
 */
import { fileURLToPath } from "node:url";
import { hashPassword } from "../lib/crypto.js";
import { INDUSTRIES } from "@connect/shared";
import { createDb, type Sql } from "./index.js";
import { CERTIFICATIONS, LOCATIONS, ROLES, SKILLS, TOPICS } from "./taxonomy.js";

export async function seedTaxonomy(sql: Sql) {
  for (const industry of INDUSTRIES) {
    for (const name of ROLES[industry]) await sql`INSERT INTO roles (name, industry) VALUES (${name}, ${industry}) ON CONFLICT DO NOTHING`;
    for (const name of SKILLS[industry]) await sql`INSERT INTO skills (name, industry) VALUES (${name}, ${industry}) ON CONFLICT DO NOTHING`;
    for (const name of TOPICS[industry]) await sql`INSERT INTO topics (name, industry) VALUES (${name}, ${industry}) ON CONFLICT DO NOTHING`;
  }
  for (const [name, issuer, industry] of CERTIFICATIONS) await sql`INSERT INTO cert_catalog (name, issuer, industry) VALUES (${name}, ${issuer}, ${industry}) ON CONFLICT DO NOTHING`;
  for (const [name, state, country] of LOCATIONS) await sql`INSERT INTO locations (name, state, country) VALUES (${name}, ${state}, ${country}) ON CONFLICT DO NOTHING`;
}

async function user(sql: Sql, email: string, name: string, stage: "working" | "fresher", pw: string, extra: Record<string, unknown> = {}) {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO users (email, password_hash, email_verified_at, terms_accepted_at, age_confirmed_at, platform_role)
    VALUES (${email}, ${pw}, now(), now(), now(), ${(extra.platformRole as string) ?? "user"})
    ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`;
  await sql`INSERT INTO employee_profiles (user_id, name, career_stage, headline, primary_role_id, location_id, industry)
    VALUES (${u.id}, ${name}, ${stage}, ${(extra.headline as string) ?? null}, ${(extra.roleId as number) ?? null}, ${(extra.locationId as number) ?? null}, ${(extra.industry as string) ?? null})
    ON CONFLICT (user_id) DO NOTHING`;
  return u.id;
}

export async function seedDemo(sql: Sql) {
  const pw = await hashPassword("password1234");
  const role = async (n: string) => (await sql`SELECT id FROM roles WHERE name = ${n}`)[0].id as number;
  const loc = async (n: string) => (await sql`SELECT id FROM locations WHERE name = ${n}`)[0].id as number;
  const blr = await loc("Bengaluru");
  await user(sql, "admin@connect.local", "Platform Admin", "working", pw, { platformRole: "admin" });
  const owner = await user(sql, "owner@acme.test", "Ravi Menon", "working", pw, { headline: "Engineering Manager at Acme", roleId: await role("Engineering Manager"), locationId: blr, industry: "it" });
  const rec = await user(sql, "recruiter@acme.test", "Priya Shah", "working", pw, { headline: "Talent partner", roleId: await role("Business Analyst"), locationId: blr, industry: "it" });
  const seeker = await user(sql, "asha@example.com", "Asha Rao", "working", pw, { headline: "Backend engineer, Java and Go", roleId: await role("Backend Engineer"), locationId: blr, industry: "it" });
  await user(sql, "fresher@example.com", "Kabir Singh", "fresher", pw, { headline: "B.Tech CSE 2026, looking for my first role", roleId: await role("Software Engineer"), locationId: await loc("Pune"), industry: "it" });

  const [existing] = await sql`SELECT id FROM companies WHERE domain = 'acme.test'`;
  if (existing) return;
  const [acme] = await sql`INSERT INTO companies (name, type, industry, size_band, website, domain, hq_location_id, about, verification_status, domain_verified_at, verified_at, created_by)
    VALUES ('Acme Software', 'company', 'it', '201-1000', 'https://acme.test', 'acme.test', ${blr}, 'We build developer tools.', 'verified', now(), now(), ${owner}) RETURNING id`;
  await sql`INSERT INTO company_policies (company_id, notice_period_days, buyout_allowed, work_mode, probation_months, relocation_support, default_visa_sponsorship, default_hiring_foreigners)
    VALUES (${acme.id}, 60, true, 'hybrid', 6, true, false, false)`;
  const [other] = await sql`INSERT INTO companies (name, type, industry, size_band, website, domain, verification_status, created_by)
    VALUES ('Globex Marketing', 'company', 'marketing', '51-200', 'https://globex.test', 'globex.test', 'unverified', ${seeker}) RETURNING id`;
  await sql`INSERT INTO company_policies (company_id) VALUES (${other.id})`;
  for (const [uid, r, email] of [[owner, "owner", "ravi@acme.test"], [rec, "recruiter", "priya@acme.test"]] as const) {
    await sql`INSERT INTO company_members (company_id, user_id, role, added_by) VALUES (${acme.id}, ${uid}, ${r}, ${owner})`;
    await sql`INSERT INTO work_emails (user_id, company_id, email) VALUES (${uid}, ${acme.id}, ${email})`;
    await sql`INSERT INTO employment_entries (user_id, company_id, title, employment_type, start_date, is_current, status, verified_via, decided_at)
      VALUES (${uid}, ${acme.id}, ${r === "owner" ? "Engineering Manager" : "Talent Partner"}, 'full_time', '2022-04-01', true, 'verified', 'work_email', now())`;
  }
  // Asha's past job at Acme is waiting for approval.
  await sql`INSERT INTO employment_entries (user_id, company_id, title, employment_type, start_date, end_date, is_current)
    VALUES (${seeker}, ${acme.id}, 'Software Engineer', 'full_time', '2021-07-01', '2023-12-31', false)`;
  const jobs = [
    ["Senior Backend Engineer (Go)", "Backend Engineer", 3500000, 5500000, ["Go", "PostgreSQL", "Kubernetes"]],
    ["Frontend Engineer (React)", "Frontend Engineer", 1800000, 3200000, ["React", "TypeScript"]],
  ] as const;
  for (const [title, r, min, max, skills] of jobs) {
    const [j] = await sql`INSERT INTO jobs (company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max, openings,
      salary_min, salary_max, visa_sponsorship, hiring_foreigners, relocation_support, hiring_type, status, published_at, expires_at)
      VALUES (${acme.id}, ${rec}, ${title}, ${await role(r)}, ${"You will design, build and run services used by thousands of developers. We value clear writing, ownership and kindness."},
        'hybrid', 'full_time', 3, 8, 2, ${min}, ${max}, false, false, true, 'direct', 'open', now(), now() + interval '60 days') RETURNING id`;
    await sql`INSERT INTO job_locations (job_id, location_id) VALUES (${j.id}, ${blr})`;
    for (const s of skills) await sql`INSERT INTO job_skills (job_id, skill_id) SELECT ${j.id}, id FROM skills WHERE name = ${s}`;
  }
}

/**
 * Phase 2 demo content: diaries, an achievement, a company blog, follows, comments and likes.
 * Runs once (when no posts exist), so it also fills a demo database seeded before Phase 2.
 */
export async function seedDemoContent(sql: Sql) {
  if ((await sql`SELECT 1 FROM posts LIMIT 1`).length) return false;
  const uid = async (email: string) => (await sql`SELECT id FROM users WHERE email = ${email}`)[0]?.id as string | undefined;
  const [owner, rec, asha, kabir] = await Promise.all(["owner@acme.test", "recruiter@acme.test", "asha@example.com", "fresher@example.com"].map(uid));
  const [acme] = await sql`SELECT id FROM companies WHERE domain = 'acme.test'`;
  if (!owner || !rec || !asha || !kabir || !acme) return false;
  const topic = async (n: string) => (await sql`SELECT id FROM topics WHERE name = ${n}`)[0].id as number;
  const ago = (h: number) => new Date(Date.now() - h * 3600e3);
  const post = async (o: Record<string, unknown>) => (await sql`INSERT INTO posts ${sql(o as any)} RETURNING id`)[0].id as string;

  for (const [f, t] of [[asha, owner], [asha, kabir], [kabir, asha], [owner, asha], [rec, asha], [kabir, owner]]) {
    await sql`INSERT INTO follows (follower_user_id, target_type, target_id) VALUES (${f}, 'user', ${t}) ON CONFLICT DO NOTHING`;
  }
  for (const f of [asha, kabir]) await sql`INSERT INTO follows (follower_user_id, target_type, target_id) VALUES (${f}, 'company', ${acme.id}) ON CONFLICT DO NOTHING`;

  const d1 = await post({ type: "diary", author_user_id: owner, topic_id: await topic("Engineering"), published_at: ago(30),
    body: "We stopped doing status meetings and moved to a written update every Friday. Two months in: fewer interruptions, better decisions, and people who were quiet in meetings now write the most thoughtful updates." });
  const d2 = await post({ type: "diary", author_user_id: kabir, topic_id: await topic("Engineering"), published_at: ago(20),
    body: "Third technical interview this month. What finally helped: explaining my thinking out loud before writing any code. The interviewer said that mattered more than the final answer." });
  const [ed] = await sql`INSERT INTO education (user_id, institution, degree, field, start_year, end_year) VALUES (${kabir}, 'College of Engineering Pune', 'B.Tech', 'Computer Engineering', 2022, 2026) RETURNING id`;
  await post({ type: "achievement", author_user_id: kabir, education_id: ed.id, published_at: ago(12), body: "Graduated! Grateful to my teachers and my batchmates." });
  const blog = await post({ type: "blog", author_user_id: owner, author_company_id: acme.id, topic_id: await topic("Engineering"), published_at: ago(6),
    title: "How we review code at Acme",
    body: "Code review is where most of our learning happens. Here is what we have settled on after three years.\n\n## Small changes\n\nWe aim for pull requests a reviewer can read in fifteen minutes. Big changes are split behind a flag.\n\n## Two kinds of comments\n\n- **Must fix**: correctness, security, or something that will hurt users.\n- **Suggestion**: taste. The author decides.\n\n## Reply within a working day\n\nA review that waits a week costs more than a review that is a little rushed.\n\nWe are hiring backend engineers in Bengaluru: see our open jobs on the company page." });
  const d3 = await post({ type: "diary", author_user_id: asha, topic_id: await topic("Engineering"), published_at: ago(2),
    body: "Spent the day chasing a slow query. The fix was a missing index on a foreign key, again. Writing it down so future me checks that first." });

  const c1 = (await sql`INSERT INTO comments (post_id, author_user_id, body, created_at) VALUES (${d3}, ${kabir}, 'Which tool did you use to find it? EXPLAIN ANALYZE?', ${ago(1.5)}) RETURNING id`)[0].id;
  await sql`INSERT INTO comments (post_id, parent_id, author_user_id, body, created_at) VALUES (${d3}, ${c1}, ${asha}, 'Yes, EXPLAIN ANALYZE plus pg_stat_statements to find the worst offenders.', ${ago(1)})`;
  await sql`INSERT INTO comments (post_id, author_user_id, as_company_id, body, created_at) VALUES (${blog}, ${rec}, ${acme.id}, 'Happy to answer questions about how reviews work for new joiners.', ${ago(5)})`;
  await sql`INSERT INTO comments (post_id, author_user_id, body, created_at) VALUES (${d2}, ${owner}, 'Great advice for anyone interviewing. Thinking out loud is exactly what we look for.', ${ago(18)})`;
  for (const [t, u] of [[d1, asha], [d1, rec], [d2, asha], [d2, owner], [blog, asha], [blog, kabir], [d3, kabir], [d3, owner]]) {
    await sql`INSERT INTO reactions (target_type, target_id, user_id) VALUES ('post', ${t}, ${u}) ON CONFLICT DO NOTHING`;
  }
  return true;
}

/**
 * Phase 3 demo content: a certification on Asha's profile (posted to the feed) and a must-have certification
 * on one Acme job. Runs once (when no job has must-have certifications), so it also fills older demo databases.
 */
export async function seedPhase3Demo(sql: Sql) {
  if ((await sql`SELECT 1 FROM job_required_certs LIMIT 1`).length) return false;
  const [asha] = await sql`SELECT id FROM users WHERE email = 'asha@example.com'`;
  const [job] = await sql`SELECT j.id FROM jobs j JOIN companies c ON c.id = j.company_id WHERE c.domain = 'acme.test' AND j.title LIKE 'Senior Backend%'`;
  if (!asha || !job) return false;
  const cert = async (name: string) => (await sql`SELECT id, name, issuer FROM cert_catalog WHERE name = ${name}`)[0];
  const aws = await cert("AWS Certified Solutions Architect – Associate");
  const cka = await cert("Certified Kubernetes Administrator (CKA)");
  await sql`INSERT INTO job_required_certs (job_id, catalog_id) VALUES (${job.id}, ${cka.id})`;
  const [c] = await sql`INSERT INTO certifications (user_id, catalog_id, name, issuer, issued_on, expires_on)
    VALUES (${asha.id}, ${aws.id}, ${aws.name}, ${aws.issuer}, '2025-03-10', '2028-03-10') RETURNING id`;
  await sql`INSERT INTO posts (type, author_user_id, certification_id, body, published_at)
    VALUES ('achievement', ${asha.id}, ${c.id}, 'Passed the AWS Solutions Architect exam. Next up: Kubernetes.', now() - interval '1 hour')`;
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sql = createDb();
  try {
    await seedTaxonomy(sql);
    console.log("seeded taxonomy");
    const already = (await sql`SELECT 1 FROM users WHERE email = 'admin@connect.local'`).length > 0;
    if (process.argv.includes("--demo") && already) console.log("demo data already present, skipping");
    else if (process.argv.includes("--demo")) {
      await seedDemo(sql);
      console.log("seeded demo data (password for all demo accounts: password1234)");
    }
    if (process.argv.includes("--demo") && (await seedDemoContent(sql))) console.log("seeded demo posts");
    if (process.argv.includes("--demo") && (await seedPhase3Demo(sql))) console.log("seeded Phase 3 demo data");
  } finally {
    await sql.end();
  }
}
