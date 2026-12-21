import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Sql } from "../src/db/index.js";
import {
  seedCoursesDemo, seedDemo, seedDemoContent, seedListedJobsDemo, seedMessagesDemo, seedPhase3Demo, seedRecommendationsDemo, seedTalentDemo,
} from "../src/db/seed.js";
import { DEMO_EMAILS, removeDemoData } from "../src/db/remove-demo.js";
import { setup, signup } from "./helpers.js";

let app: FastifyInstance;
let sql: Sql;

beforeAll(async () => {
  ({ app, sql } = await setup());
  await seedDemo(sql);
  for (const f of [seedDemoContent, seedPhase3Demo, seedCoursesDemo, seedRecommendationsDemo, seedMessagesDemo, seedTalentDemo, seedListedJobsDemo]) await f(sql);
});
afterAll(async () => {
  await app.close();
  await sql.end();
});

describe("removing the sample data from the live site (21 Dec)", () => {
  it("keeps everything until a real platform admin exists, then removes only the demo data, once", async () => {
    // A real member who used the demo content: follows Acme and Asha, liked a demo post, applied to an Acme job, saved it.
    const real = await signup(app, sql, { name: "Real Member" });
    const [acme] = await sql`SELECT id FROM companies WHERE domain = 'acme.test'`;
    const [asha] = await sql`SELECT id FROM users WHERE email = 'asha@example.com'`;
    const [demoPost] = await sql`SELECT id FROM posts WHERE author_user_id = ${asha.id} LIMIT 1`;
    const [acmeJob] = await sql`SELECT id FROM jobs WHERE company_id = ${acme.id} LIMIT 1`;
    await sql`INSERT INTO follows (follower_user_id, target_type, target_id) VALUES (${real.id}, 'company', ${acme.id}), (${real.id}, 'user', ${asha.id})`;
    await sql`INSERT INTO reactions (target_type, target_id, user_id) VALUES ('post', ${demoPost.id}, ${real.id})`;
    await sql`INSERT INTO applications (job_id, user_id, profile_snapshot, expires_at) VALUES (${acmeJob.id}, ${real.id}, '{}', now() + interval '30 days')`;
    await sql`INSERT INTO saved_jobs (user_id, job_id) VALUES (${real.id}, ${acmeJob.id})`;
    await sql`INSERT INTO notifications (user_id, type, payload) VALUES (${real.id}, 'followed', ${sql.json({ followerId: asha.id })})`;
    const mine = await real.req("POST", "/posts", { type: "diary", topicId: (await sql`SELECT id FROM topics WHERE active LIMIT 1`)[0].id, body: "My first real post." });
    expect(mine.status).toBe(201);

    // A real job the demo admin listed for the platform must survive and move to the real admin.
    const [listed] = await sql`SELECT * FROM jobs WHERE apply_url LIKE 'https://example.com/careers/%' LIMIT 1`;
    const [realListed] = await sql`INSERT INTO jobs (company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max,
        hiring_type, employer_name, apply_url, status, published_at, expires_at)
      VALUES (${listed.company_id}, ${listed.created_by}, 'Real listed job', ${listed.role_id}, ${listed.description}, 'remote', 'full_time', 1, 3,
        'direct', 'Real Employer', 'https://careers.real-employer.in/1', 'open', now(), now() + interval '30 days') RETURNING id`;

    const before = await removeDemoData(sql);
    expect(before.ran).toBe(false);
    expect((await sql`SELECT 1 FROM users WHERE email = 'admin@connect.local'`).length).toBe(1);

    const admin = await signup(app, sql, { name: "Ritwick Admin" });
    await sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    const r = await removeDemoData(sql);
    expect(r.ran).toBe(true);
    if (!r.ran) return;
    expect(r.admin).toBe(admin.email);
    expect(r.counts).toMatchObject({ accounts: 7, companies: 2, jobs: 5, courses: 2 });

    expect((await sql`SELECT 1 FROM users WHERE email = ANY(${DEMO_EMAILS})`).length).toBe(0);
    expect((await sql`SELECT 1 FROM companies WHERE domain IN ('acme.test', 'globex.test')`).length).toBe(0);
    expect((await sql`SELECT 1 FROM courses`).length).toBe(0);
    expect((await sql`SELECT 1 FROM conversations`).length).toBe(0);
    expect((await sql`SELECT 1 FROM recommendations`).length).toBe(0);
    expect((await sql`SELECT 1 FROM jobs WHERE apply_url LIKE 'https://example.com/careers/%'`).length).toBe(0);

    // Real data stays.
    expect((await sql`SELECT 1 FROM users WHERE id IN (${real.id}, ${admin.id})`).length).toBe(2);
    expect((await sql`SELECT 1 FROM posts WHERE id = ${mine.body.id}`).length).toBe(1);
    expect((await sql`SELECT created_by FROM jobs WHERE id = ${realListed.id}`)[0].created_by).toBe(admin.id);
    expect((await sql`SELECT 1 FROM companies WHERE is_platform`).length).toBe(1);
    expect((await sql`SELECT 1 FROM follows WHERE follower_user_id = ${real.id}`).length).toBe(0);
    expect((await sql`SELECT 1 FROM reactions WHERE user_id = ${real.id}`).length).toBe(0);
    expect((await sql`SELECT 1 FROM notifications WHERE user_id = ${real.id} AND type = 'followed'`).length).toBe(0);
    expect((await sql`SELECT 1 FROM cert_catalog`).length).toBeGreaterThan(0);

    // The real member's feed and the jobs page still work.
    expect((await real.req("GET", "/feed/explore")).status).toBe(200);
    expect((await real.req("GET", "/feed/following")).status).toBe(200);
    expect((await real.req("GET", "/jobs")).status).toBe(200);

    expect(await removeDemoData(sql)).toEqual({ ran: false, reason: "already removed" });
  });
});
