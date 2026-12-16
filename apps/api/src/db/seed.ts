/**
 * Seeds taxonomy lists (always) and, with --demo, a small data set for trying the app locally:
 *   admin@connect.local, owner@acme.test, recruiter@acme.test, asha@example.com (all with password "password1234")
 */
import { fileURLToPath } from "node:url";
import { hashPassword } from "../lib/crypto.js";
import { createDb, type Sql } from "./index.js";
import { LOCATIONS, ROLES, SKILLS, TOPICS } from "./taxonomy.js";

export async function seedTaxonomy(sql: Sql) {
  for (const industry of ["it", "marketing"] as const) {
    for (const name of ROLES[industry]) await sql`INSERT INTO roles (name, industry) VALUES (${name}, ${industry}) ON CONFLICT DO NOTHING`;
    for (const name of SKILLS[industry]) await sql`INSERT INTO skills (name, industry) VALUES (${name}, ${industry}) ON CONFLICT DO NOTHING`;
  }
  for (const name of TOPICS) await sql`INSERT INTO topics (name) VALUES (${name}) ON CONFLICT DO NOTHING`;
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
  } finally {
    await sql.end();
  }
}
