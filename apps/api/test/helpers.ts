import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createDb, type Sql } from "../src/db/index.js";
import { migrate } from "../src/db/migrate.js";
import { seedTaxonomy } from "../src/db/seed.js";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://connect:connect@localhost:5432/connect_test";

export async function setup(): Promise<{ app: FastifyInstance; sql: Sql }> {
  const sql = createDb(TEST_DB);
  await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(sql, () => {});
  await seedTaxonomy(sql);
  const app = await buildApp({ db: sql, logger: false, rateLimit: false });
  return { app, sql };
}

export interface Client {
  id: string;
  token: string;
  req: (method: string, url: string, body?: unknown) => Promise<{ status: number; body: any }>;
}

/** Calls the API as a bearer-token client (the mobile path), so no CSRF header is needed. */
export function client(app: FastifyInstance, id: string, token: string): Client {
  return {
    id,
    token,
    req: async (method, url, body) => {
      const r = await app.inject({ method: method as any, url, payload: body as any, headers: { authorization: `Bearer ${token}` } });
      return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
    },
  };
}

let n = 0;
export async function signup(app: FastifyInstance, sql: Sql, opts: { name?: string; fresher?: boolean; verify?: boolean; email?: string; under18?: boolean } = {}) {
  const email = opts.email ?? `user${++n}_${Date.now()}@example.com`;
  const r = await app.inject({
    method: "POST", url: "/auth/signup",
    payload: { email, password: "correct horse battery", name: opts.name ?? `User ${n}`, careerStage: opts.fresher ? "fresher" : "working", confirmAge18: true, acceptTerms: true },
  });
  if (r.statusCode !== 201) throw new Error(`signup failed: ${r.body}`);
  const { userId, token } = JSON.parse(r.body);
  if (opts.verify !== false) await sql`UPDATE users SET email_verified_at = now() WHERE id = ${userId}`;
  // Sign-up is 18+ (21 Dec). under18 mimics an older account that joined when sign-up was 16+ and never confirmed 18.
  if (opts.under18) await sql`UPDATE users SET adult_confirmed_at = NULL WHERE id = ${userId}`;
  return { ...client(app, userId, token), email };
}

export async function lastEmail(sql: Sql, to: string) {
  const [m] = await sql`SELECT * FROM dev_outbox WHERE to_email = ${to} ORDER BY id DESC LIMIT 1`;
  return m as { subject: string; body: string } | undefined;
}

export const ids = async (sql: Sql) => ({
  role: (await sql`SELECT id FROM roles WHERE name = 'Backend Engineer'`)[0].id as number,
  role2: (await sql`SELECT id FROM roles WHERE name = 'Frontend Engineer'`)[0].id as number,
  loc: (await sql`SELECT id FROM locations WHERE name = 'Bengaluru'`)[0].id as number,
  loc2: (await sql`SELECT id FROM locations WHERE name = 'Pune'`)[0].id as number,
});

/** Creates a verified company via the real flow: create, send work-email code, confirm. Returns the owner client and company id. */
export async function verifiedCompany(app: FastifyInstance, sql: Sql, domain: string, type: "company" | "agency" = "company") {
  const owner = await signup(app, sql, { name: `Owner of ${domain}` });
  const c = await owner.req("POST", "/companies", {
    name: domain.split(".")[0].toUpperCase(), type, industry: "it", sizeBand: "51-200", website: `https://${domain}`, domain,
    yourTitle: "Founder", yourStartDate: "2020-01-01",
  });
  if (c.status !== 201) throw new Error(JSON.stringify(c.body));
  await owner.req("POST", `/companies/${c.body.id}/work-email/start`, { workEmail: `boss@${domain}` });
  const mail = await lastEmail(sql, `boss@${domain}`);
  const code = mail!.body.match(/\d{6}/)![0];
  const conf = await owner.req("POST", `/companies/${c.body.id}/work-email/confirm`, { code });
  if (conf.status !== 200) throw new Error(JSON.stringify(conf.body));
  return { owner, companyId: c.body.id as string };
}

/** Makes `user` a verified current employee with a confirmed work email, then grants `role`. */
export async function addMember(app: FastifyInstance, sql: Sql, owner: Client, companyId: string, domain: string, user: Client, role: string) {
  const e = await user.req("POST", "/me/employment", { companyId, title: "Engineer", employmentType: "full_time", startDate: "2023-01-01", isCurrent: true });
  await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" });
  const local = `m${Math.random().toString(36).slice(2, 8)}@${domain}`;
  await user.req("POST", `/companies/${companyId}/work-email/start`, { workEmail: local });
  const code = (await lastEmail(sql, local))!.body.match(/\d{6}/)![0];
  await user.req("POST", `/companies/${companyId}/work-email/confirm`, { code });
  const r = await owner.req("PUT", `/companies/${companyId}/members`, { userId: user.id, role });
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  return e.body.id as string;
}

export async function readyProfile(c: Client, roleId: number, fresher = false) {
  await c.req("PATCH", "/me/profile", { headline: "Engineer", primaryRoleId: roleId, ...(fresher ? { careerStage: "fresher" } : {}) });
}

export function validJob(roleId: number, locId: number, over: Record<string, unknown> = {}) {
  return {
    title: "Backend Engineer", roleId, description: "Build and run APIs for our hiring platform. Go, Postgres, and care.", locationIds: [locId],
    workMode: "hybrid", employmentType: "full_time", expMin: 2, expMax: 6, salaryMin: 2000000, salaryMax: 3500000, currency: "INR", payPeriod: "year",
    visaSponsorship: false, hiringForeigners: false, relocationSupport: true, ...over,
  };
}
