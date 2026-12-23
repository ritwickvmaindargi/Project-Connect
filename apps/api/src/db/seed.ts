/**
 * Seeds taxonomy lists (always) and, with --demo, a small data set for trying the app locally:
 *   admin@connect.local, owner@acme.test, recruiter@acme.test, asha@example.com, arjun@example.com, meera@example.com (all with password "password1234")
 */
import { fileURLToPath } from "node:url";
import { hashPassword } from "../lib/crypto.js";
import { sharedCompanies } from "../modules/recommendations.js";
import { platformCompanyId } from "../modules/platform-jobs.js";
import { INDUSTRIES } from "@connect/shared";
import { createDb, type Sql } from "./index.js";
import { ensurePlatformAdmin, removeDemoData } from "./remove-demo.js";
import { CERTIFICATIONS, LOCATIONS, ROLES, SHARED_SKILLS, SKILLS, TOPICS } from "./taxonomy.js";

/**
 * Adds missing list entries. This runs on every start of the live API, before it can answer anyone, so each list is one
 * statement: a statement per name is about 1,000 round trips, which took minutes with the database in another region.
 */
export async function seedTaxonomy(sql: Sql) {
  const byIndustry = (lists: Record<string, readonly string[]>) => INDUSTRIES.flatMap((industry) => lists[industry].map((name) => ({ name, industry: industry as string | null })));
  const skills = [...byIndustry(SKILLS), ...SHARED_SKILLS.map((name) => ({ name, industry: null }))];
  const certs = CERTIFICATIONS.map(([name, issuer, industry]) => ({ name, issuer, industry }));
  const locations = LOCATIONS.map(([name, state, country]) => ({ name, state, country }));
  // ORDER BY n keeps the list order: when a name appears twice, the first one wins.
  await sql`INSERT INTO roles (name, industry) SELECT x->>'name', x->>'industry' FROM jsonb_array_elements(${sql.json(byIndustry(ROLES))}) WITH ORDINALITY t(x, n) ORDER BY n ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO skills (name, industry) SELECT x->>'name', x->>'industry' FROM jsonb_array_elements(${sql.json(skills)}) WITH ORDINALITY t(x, n) ORDER BY n ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO topics (name, industry) SELECT x->>'name', x->>'industry' FROM jsonb_array_elements(${sql.json(byIndustry(TOPICS))}) WITH ORDINALITY t(x, n) ORDER BY n ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO cert_catalog (name, issuer, industry) SELECT x->>'name', x->>'issuer', x->>'industry' FROM jsonb_array_elements(${sql.json(certs)}) WITH ORDINALITY t(x, n) ORDER BY n ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO locations (name, state, country) SELECT x->>'name', x->>'state', x->>'country' FROM jsonb_array_elements(${sql.json(locations)}) WITH ORDINALITY t(x, n) ORDER BY n ON CONFLICT DO NOTHING`;
}

async function user(sql: Sql, email: string, name: string, stage: "working" | "fresher", pw: string, extra: Record<string, unknown> = {}) {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO users (email, password_hash, email_verified_at, terms_accepted_at, age_confirmed_at, adult_confirmed_at, platform_role)
    VALUES (${email}, ${pw}, now(), now(), now(), now(), ${(extra.platformRole as string) ?? "user"})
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
 * Recommendations demo (17 Dec): Ravi recommended Priya (highlighted on her profile) and asked her for one back,
 * so logging in as Priya shows both sides. Runs once (when no recommendations exist), only if they still worked together.
 */
export async function seedRecommendationsDemo(sql: Sql) {
  if ((await sql`SELECT 1 FROM recommendations LIMIT 1`).length) return false;
  const [ravi] = await sql`SELECT id FROM users WHERE email = 'owner@acme.test'`;
  const [priya] = await sql`SELECT id FROM users WHERE email = 'recruiter@acme.test'`;
  if (!ravi || !priya) return false;
  const [co] = await sharedCompanies(sql, ravi.id, priya.id);
  if (!co) return false;
  await sql`INSERT INTO recommendations (author_id, recipient_id, company_id, relationship, body, highlighted, highlighted_at)
    VALUES (${ravi.id}, ${priya.id}, ${co.id}, 'same_team', ${"Priya rebuilt how we hire engineers at Acme. She cut our time to offer from six weeks to three, and every candidate I spoke to mentioned how clear and kind the process felt. She is the first person I would call to set up a hiring team."}, true, now())`;
  await sql`INSERT INTO recommendation_requests (requester_id, recommender_id, company_id, message)
    VALUES (${ravi.id}, ${priya.id}, ${co.id}, 'Would you write a few lines about how we ran the 2025 campus hiring drive together?')`;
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

/**
 * Listed jobs demo (20 Dec): three jobs the platform lists for other (made-up) employers, one without pay details.
 * Runs once (when the platform has listed nothing), so it also fills older demo databases.
 */
export async function seedListedJobsDemo(sql: Sql) {
  const [admin] = await sql`SELECT id FROM users WHERE email = 'admin@connect.local'`;
  if (!admin) return false;
  const companyId = await platformCompanyId(sql);
  if ((await sql`SELECT 1 FROM jobs WHERE company_id = ${companyId} LIMIT 1`).length) return false;
  const role = async (name: string) => (await sql`SELECT id FROM roles WHERE name = ${name}`)[0]?.id;
  const loc = async (name: string) => (await sql`SELECT id FROM locations WHERE name = ${name}`)[0]?.id;
  const jobs = [
    { title: "Data Engineer", role: "Data Engineer", employer: "Northwind Analytics", loc: "Bengaluru", mode: "hybrid", exp: [3, 6], pay: [2200000, 3600000], visa: false, slug: "data-engineer",
      desc: "Northwind Analytics is growing its data platform team. You will build batch and streaming pipelines on Spark and Kafka, own data quality checks, and work with analysts on the models they rely on every day. Python and SQL are a must; experience with Airflow or dbt is a plus." },
    { title: "Performance Marketing Manager", role: "Performance Marketing Manager", employer: "Bluepeak Digital", loc: "Mumbai", mode: "onsite", exp: [4, 8], pay: [1800000, 3000000], visa: false, slug: "performance-marketing",
      desc: "Bluepeak Digital runs paid campaigns for consumer brands across India. Lead a team of four, plan budgets across search and social, and report results to clients every week. You know Google Ads and Meta Ads inside out and enjoy testing creative and landing pages." },
    { title: "Frontend Engineer", role: "Frontend Engineer", employer: "Lumen Health Tech", loc: "Pune", mode: "remote", exp: [2, 5], pay: null, visa: null, slug: "frontend",
      desc: "Lumen Health Tech builds appointment and records software for clinics. Join the web team to build fast, accessible screens in React and TypeScript, working closely with designers and doctors who use the product." },
  ];
  for (const j of jobs) {
    const [r, l] = [await role(j.role), await loc(j.loc)];
    if (!r || !l) continue;
    const [row] = await sql`
      INSERT INTO jobs (company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max, salary_min, salary_max,
        visa_sponsorship, hiring_foreigners, hiring_type, employer_name, apply_url, status, published_at, expires_at)
      VALUES (${companyId}, ${admin.id}, ${j.title}, ${r}, ${j.desc}, ${j.mode}, 'full_time', ${j.exp[0]}, ${j.exp[1]}, ${j.pay?.[0] ?? null}, ${j.pay?.[1] ?? null},
        ${j.visa}, ${j.visa}, 'direct', ${j.employer}, ${`https://example.com/careers/${j.slug}`}, 'open', now() - interval '2 hours', now() + interval '60 days')
      RETURNING id`;
    await sql`INSERT INTO job_locations (job_id, location_id) VALUES (${row.id}, ${l})`;
  }
  return true;
}

/**
 * Courses demo (17 Dec): two sample courses so the Courses tab is not empty. Real content comes from Ritwick;
 * retire or delete these from Admin > Courses. The free one counts as the CKA certification, which an Acme job requires.
 */
export async function seedCoursesDemo(sql: Sql) {
  if ((await sql`SELECT 1 FROM courses LIMIT 1`).length) return false;
  const [admin] = await sql`SELECT id FROM users WHERE email = 'admin@connect.local'`;
  if (!admin) return false;
  const [cka] = await sql`SELECT id FROM cert_catalog WHERE name = 'Certified Kubernetes Administrator (CKA)'`;
  const roles = async (...names: string[]) => (await sql`SELECT id FROM roles WHERE name = ANY(${names})`).map((r) => r.id as number);
  const make = async (o: { title: string; summary: string; industry: string; level: string; price: number; cert: number | null; roleIds: number[]; skillNames: string[]; drawn: number; minutes: number;
    chapters: [string, string][]; questions: [string, string[], number[], number][] }) => {
    const [c] = await sql`INSERT INTO courses (title, summary, industry, level, price_inr, status, pass_mark, questions_drawn, time_limit_min, cert_catalog_id, created_by, published_at)
      VALUES (${o.title}, ${o.summary}, ${o.industry}, ${o.level}, ${o.price}, 'published', 70, ${o.drawn}, ${o.minutes}, ${o.cert}, ${admin.id}, now()) RETURNING id`;
    for (const r of o.roleIds) await sql`INSERT INTO course_roles (course_id, role_id) VALUES (${c.id}, ${r})`;
    await sql`INSERT INTO course_skills (course_id, skill_id) SELECT ${c.id}, id FROM skills WHERE name = ANY(${o.skillNames})`;
    const ids: string[] = [];
    for (const [i, [title, body]] of o.chapters.entries()) ids.push((await sql`INSERT INTO course_chapters (course_id, position, title, body) VALUES (${c.id}, ${i + 1}, ${title}, ${body}) RETURNING id`)[0].id);
    for (const [text, options, correct, ch] of o.questions) {
      await sql`INSERT INTO course_questions (course_id, chapter_id, text, options, correct) VALUES (${c.id}, ${ids[ch]}, ${text}, ${sql.json(options)}, ${correct})`;
    }
  };
  await make({
    title: "Kubernetes essentials (sample)", industry: "it", level: "beginner", price: 0, cert: cka?.id ?? null, skillNames: ["Kubernetes"], drawn: 5, minutes: 10,
    roleIds: await roles("Backend Engineer", "DevOps Engineer", "Cloud Engineer", "Site Reliability Engineer"),
    summary: "A short sample course to show how Courses work: read four one-page chapters, then pass a 10-minute exam to earn a verified badge and certificate.",
    chapters: [
      ["What Kubernetes does", "## Containers at scale\n\nKubernetes runs **containers** across a group of machines called a **cluster**. You describe what you want, and Kubernetes keeps it that way.\n\n- It restarts containers that fail\n- It spreads work across machines\n- It rolls out new versions gradually"],
      ["Pods and deployments", "## Pods\n\nA **pod** is the smallest unit Kubernetes runs: one or more containers that share a network address.\n\n## Deployments\n\nA **deployment** keeps a set number of identical pods running and replaces them when you ship a new version."],
      ["Services", "## Reaching your pods\n\nPods come and go, so their addresses change. A **service** gives a stable name and address in front of a set of pods and spreads traffic between them."],
      ["Configuration", "## ConfigMaps and Secrets\n\nKeep settings out of your container images. A **ConfigMap** holds plain settings; a **Secret** holds passwords and keys.\n\nThat is the end of the chapters. Press the button below to go to the exam."],
    ],
    questions: [
      ["What is the smallest unit Kubernetes runs?", ["Pod", "Node", "Service", "Cluster"], [0], 1],
      ["What keeps a set number of identical pods running?", ["Deployment", "Secret", "ConfigMap", "Namespace"], [0], 1],
      ["What gives pods a stable name and address?", ["Service", "Pod", "Volume", "Image"], [0], 2],
      ["Where should you keep a database password?", ["Secret", "ConfigMap", "Container image", "Pod name"], [0], 3],
      ["What is a group of machines running Kubernetes called?", ["Cluster", "Pod", "Deployment", "Registry"], [0], 0],
      ["Which of these does Kubernetes do for you?", ["Restart failed containers", "Write your code", "Roll out new versions gradually"], [0, 2], 0],
      ["Where should plain, non-secret settings go?", ["ConfigMap", "Secret", "Service", "Deployment"], [0], 3],
    ],
  });
  await make({
    title: "Digital marketing foundations (sample)", industry: "marketing", level: "beginner", price: 999, cert: null, skillNames: ["SEO", "Google Ads"], drawn: 4, minutes: 10,
    roleIds: await roles("Digital Marketing Specialist", "SEO Specialist", "Content Marketer", "Social Media Manager"),
    summary: "A sample paid course. Checkout is not live yet, so the Buy button is disabled; an admin can give access from Admin > Courses > Learners.",
    chapters: [
      ["The marketing funnel", "## Awareness, consideration, conversion\n\nPeople move from hearing about you, to comparing options, to buying. Each stage needs different content."],
      ["Search and social", "## Search\n\nSearch catches people who already want something.\n\n## Social\n\nSocial reaches people before they search."],
      ["Measuring results", "## What to track\n\n- Cost per lead\n- Conversion rate\n- Return on ad spend"],
    ],
    questions: [
      ["Which stage comes first in the funnel?", ["Awareness", "Conversion", "Retention"], [0], 0],
      ["Which channel catches people who already want something?", ["Search", "Billboards", "Print"], [0], 1],
      ["Which of these are marketing metrics?", ["Cost per lead", "Conversion rate", "Lines of code"], [0, 1], 2],
      ["What does ROAS stand for?", ["Return on ad spend", "Rate of audience search", "Reach of a sponsored story"], [0], 2],
    ],
  });
  return true;
}

/**
 * Direct messages demo (17 Dec): a short chat between Asha and Kabir, who follow each other.
 * Runs once (when no chats exist), so it also fills older demo databases.
 */
export async function seedMessagesDemo(sql: Sql) {
  if ((await sql`SELECT 1 FROM conversations LIMIT 1`).length) return false;
  const uid = async (email: string) => (await sql`SELECT id FROM users WHERE email = ${email}`)[0]?.id as string | undefined;
  const [asha, kabir] = await Promise.all(["asha@example.com", "fresher@example.com"].map(uid));
  if (!asha || !kabir) return false;
  for (const [f, t] of [[asha, kabir], [kabir, asha]]) {
    await sql`INSERT INTO follows (follower_user_id, target_type, target_id) VALUES (${f}, 'user', ${t}) ON CONFLICT DO NOTHING`;
  }
  const ago = (m: number) => new Date(Date.now() - m * 60e3);
  const [a, b] = asha < kabir ? [asha, kabir] : [kabir, asha];
  const [c] = await sql`INSERT INTO conversations (user_a, user_b, last_message_at, a_read_at, b_read_at)
    VALUES (${a}, ${b}, ${ago(5)}, ${a === kabir ? ago(5) : null}, ${b === kabir ? ago(5) : null}) RETURNING id`;
  const lines: [string, string, number][] = [
    [kabir, "Hi Asha, thanks for the EXPLAIN ANALYZE tip on your post. Could I ask you a couple of questions about backend interviews?", 90],
    [asha, "Of course! Happy to help. What would you like to know?", 60],
    [kabir, "How much system design do they expect from a fresher? I have an interview at Acme next week.", 5],
  ];
  for (const [from, body, m] of lines) await sql`INSERT INTO messages (conversation_id, sender_id, body, created_at) VALUES (${c.id}, ${from}, ${body}, ${ago(m)})`;
  return true;
}

/**
 * Find candidates demo (19 Dec): Asha and Kabir turn on Open to work, and two more people who are open to work
 * (a senior DevOps engineer and a marketer) so Acme's recruiters have someone to find. Runs once.
 */
export async function seedTalentDemo(sql: Sql) {
  if ((await sql`SELECT 1 FROM users WHERE email = 'arjun@example.com'`).length) return false;
  const uid = async (email: string) => (await sql`SELECT id FROM users WHERE email = ${email}`)[0]?.id as string | undefined;
  const [asha, kabir] = await Promise.all(["asha@example.com", "fresher@example.com"].map(uid));
  const [globex] = await sql`SELECT id FROM companies WHERE domain = 'globex.test'`;
  if (!asha || !kabir || !globex) return false;
  const pw = await hashPassword("password1234");
  const role = async (n: string) => (await sql`SELECT id FROM roles WHERE name = ${n}`)[0].id as number;
  const loc = async (n: string) => (await sql`SELECT id FROM locations WHERE name = ${n}`)[0].id as number;
  const cert = async (name: string) => (await sql`SELECT id, name, issuer FROM cert_catalog WHERE name = ${name}`)[0];
  const [blr, hyd, pune, mum] = await Promise.all(["Bengaluru", "Hyderabad", "Pune", "Mumbai"].map(loc));
  const arjun = await user(sql, "arjun@example.com", "Arjun Nair", "working", pw, { headline: "Senior DevOps engineer, Kubernetes and AWS", roleId: await role("DevOps Engineer"), locationId: blr, industry: "it" });
  const meera = await user(sql, "meera@example.com", "Meera Iyer", "working", pw, { headline: "Performance marketer, Google and Meta ads", roleId: await role("Performance Marketing Manager"), locationId: mum, industry: "marketing" });
  const otw = async (id: string, roles: number[], locs: number[]) =>
    sql`UPDATE employee_profiles SET open_to_work = true, otw_role_ids = ${roles}, otw_location_ids = ${locs}, updated_at = now() WHERE user_id = ${id}`;
  await otw(asha, [await role("Backend Engineer")], [blr, hyd]);
  await otw(kabir, [await role("Software Engineer"), await role("Backend Engineer")], [pune, blr]);
  await otw(arjun, [await role("DevOps Engineer")], [blr]);
  await otw(meera, [await role("Performance Marketing Manager")], [mum, blr]);
  await sql`INSERT INTO employment_entries (user_id, company_id, title, employment_type, start_date, end_date, is_current, status)
    VALUES (${arjun}, ${globex.id}, 'Site Reliability Engineer', 'full_time', '2014-06-01', '2025-09-30', false, 'not_verified'),
           (${meera}, ${globex.id}, 'Marketing Executive', 'full_time', '2021-01-04', '2025-11-30', false, 'not_verified')`;
  for (const [id, name, on] of [[arjun, "Certified Kubernetes Administrator (CKA)", "2024-05-02"], [meera, "Google Ads Search Certification", "2025-02-14"]] as const) {
    const c = await cert(name);
    if (c) await sql`INSERT INTO certifications (user_id, catalog_id, name, issuer, issued_on) VALUES (${id}, ${c.id}, ${c.name}, ${c.issuer}, ${on})`;
  }
  return true;
}

/**
 * 18+ to apply (21 Dec): the demo people are adults, so mark them as having confirmed it. Runs every time but only
 * touches demo accounts that have not confirmed yet, so it also covers a demo database seeded before the rule.
 */
export async function seedAdultsDemo(sql: Sql) {
  const r = await sql`UPDATE users SET adult_confirmed_at = now()
    WHERE adult_confirmed_at IS NULL AND platform_role = 'user'
      AND email IN ('owner@acme.test', 'recruiter@acme.test', 'asha@example.com', 'fresher@example.com', 'arjun@example.com', 'meera@example.com')`;
  return r.count > 0;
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
    if (process.argv.includes("--demo") && (await seedCoursesDemo(sql))) console.log("seeded sample courses");
    if (process.argv.includes("--demo") && (await seedRecommendationsDemo(sql))) console.log("seeded sample recommendations");
    if (process.argv.includes("--demo") && (await seedMessagesDemo(sql))) console.log("seeded a sample chat");
    if (process.argv.includes("--demo") && (await seedTalentDemo(sql))) console.log("seeded open-to-work candidates");
    if (process.argv.includes("--demo") && (await seedListedJobsDemo(sql))) console.log("seeded jobs listed by the platform");
    if (process.argv.includes("--demo") && (await seedAdultsDemo(sql))) console.log("marked demo people as 18 or over");
    if (!process.argv.includes("--demo")) {
      // The live site (21 Dec): take the sample data off, once, as soon as a real platform admin exists.
      const a = await ensurePlatformAdmin(sql);
      if (a === "created" || a === "promoted") console.log(`platform admin ${a}`);
      const r = await removeDemoData(sql);
      console.log(r.ran ? `removed demo data (real admin: ${r.admin}) ${JSON.stringify(r.counts)}` : `demo data not removed: ${r.reason}`);
    }
  } finally {
    await sql.end();
  }
}
