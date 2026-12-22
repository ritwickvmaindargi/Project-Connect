import type { FastifyInstance } from "fastify";
import { JobFinalizeSchema, LIMITS, PlatformJobSchema, PlatformJobUpdateSchema } from "@connect/shared";
import { config } from "../config.js";
import type { Db } from "../db/index.js";
import { audit } from "../lib/audit.js";
import { requirePlatform } from "../lib/auth.js";
import { badRequest, notFound, unprocessable } from "../lib/errors.js";
import { doc, params, parse } from "../lib/validate.js";
import { jobView, loadJob, problemsFor, setLists, withLists } from "./jobs.js";

/**
 * Jobs listed by the platform itself (20 Dec, Ritwick): platform admins (not moderators) list other employers' jobs
 * from the console to bring people to the platform. They show "Listed by <platform name>", name the employer by text,
 * and people apply on the employer's own site (POST /jobs/:id/apply-click). Pay and visa fields are optional; the
 * 60-day auto-close and must-have certifications apply as for company jobs.
 */
const tags = ["admin"];

const COLS: Record<string, string> = {
  title: "title", roleId: "role_id", description: "description", workMode: "work_mode", employmentType: "employment_type",
  expMin: "exp_min", expMax: "exp_max", openings: "openings", salaryMin: "salary_min", salaryMax: "salary_max", currency: "currency",
  payPeriod: "pay_period", visaSponsorship: "visa_sponsorship", hiringForeigners: "hiring_foreigners", relocationSupport: "relocation_support",
  employerName: "employer_name", applyUrl: "apply_url",
};

/** The one platform company that listed jobs belong to; created on first use and kept in step with PLATFORM_NAME. */
export async function platformCompanyId(db: Db): Promise<string> {
  const [c] = await db<{ id: string; name: string }[]>`SELECT id, name FROM companies WHERE is_platform`;
  if (c) {
    if (c.name !== config.platformName) await db`UPDATE companies SET name = ${config.platformName} WHERE id = ${c.id}`;
    return c.id;
  }
  const [n] = await db<{ id: string }[]>`
    INSERT INTO companies (name, type, industry, size_band, website, domain, about, verification_status, verified_at, is_platform)
    VALUES (${config.platformName}, 'company', 'it', '1-10', ${config.webOrigin}, 'platform.invalid',
      ${`Jobs from employers across the industry, listed by the ${config.platformName} team. Apply on each employer's own site.`},
      'verified', now(), true)
    ON CONFLICT DO NOTHING RETURNING id`;
  return n?.id ?? (await db<{ id: string }[]>`SELECT id FROM companies WHERE is_platform`)[0].id;
}

export default async function platformJobRoutes(app: FastifyInstance) {
  const db = app.db;

  async function listedJob(req: any) {
    const u = requirePlatform(req, "admin");
    const j = await loadJob(db, params(req.params));
    if (!j || !j.is_platform || j.status === "deleted") throw notFound("Job");
    return { u, j };
  }

  app.get("/admin/platform-jobs", { schema: doc({ tags, summary: "Jobs listed by the platform, with apply-link visits" }) }, async (req) => {
    requirePlatform(req, "admin");
    const companyId = await platformCompanyId(db);
    const rows = await db`
      SELECT j.*, c.is_platform, c.name AS company_name, c.type AS company_type, c.verification_status AS company_verification, c.logo_url, r.name AS role_name,
        (SELECT count(*)::int FROM job_apply_clicks k WHERE k.job_id = j.id) AS apply_clicks,
        (SELECT count(*)::int FROM saved_jobs s WHERE s.job_id = j.id) AS saves
      FROM jobs j JOIN companies c ON c.id = j.company_id JOIN roles r ON r.id = j.role_id
      WHERE j.company_id = ${companyId} AND j.status <> 'deleted'
      ORDER BY (j.status = 'open') DESC, j.created_at DESC`;
    await withLists(db, rows);
    return {
      platformName: config.platformName,
      platformCompanyId: companyId,
      items: rows.map((j) => jobView(j, { applyUrl: j.apply_url, applyClicks: j.apply_clicks, saves: j.saves, problems: j.status === "draft" ? problemsFor(j) : [], fromCareerBoard: j.source_id != null, sourceGone: !!j.source_gone_at })),
    };
  });

  app.get("/admin/platform-jobs/:id", { schema: doc({ tags, summary: "One listed job, for editing" }) }, async (req) => {
    const { j } = await listedJob(req);
    await withLists(db, [j]);
    return jobView(j, { applyUrl: j.apply_url, problems: problemsFor(j) });
  });

  app.post("/admin/platform-jobs", { schema: doc({ tags, summary: "List another employer's job as a draft (platform admins)", body: PlatformJobSchema }) }, async (req, reply) => {
    const u = requirePlatform(req, "admin");
    const b = parse(PlatformJobSchema, req.body);
    const [role] = await db`SELECT 1 FROM roles WHERE id = ${b.roleId} AND active`;
    if (!role) throw badRequest("Unknown role");
    const companyId = await platformCompanyId(db);
    const id = await db.begin(async (tx) => {
      const [j] = await tx<{ id: string }[]>`
        INSERT INTO jobs (company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max, openings,
          salary_min, salary_max, currency, pay_period, visa_sponsorship, hiring_foreigners, relocation_support, hiring_type, employer_name, apply_url)
        VALUES (${companyId}, ${u.id}, ${b.title}, ${b.roleId}, ${b.description}, ${b.workMode}, ${b.employmentType}, ${b.expMin}, ${b.expMax}, ${b.openings},
          ${b.salaryMin}, ${b.salaryMax}, ${b.currency}, ${b.payPeriod}, ${b.visaSponsorship}, ${b.hiringForeigners}, ${b.relocationSupport}, 'direct',
          ${b.employerName}, ${b.applyUrl})
        RETURNING id`;
      await setLists(tx, j.id, b.locationIds, b.skillIds, b.requiredCertIds);
      await audit(tx, u.id, "platform_job.create", "job", j.id, null, b);
      return j.id;
    });
    reply.code(201);
    return { id };
  });

  app.patch("/admin/platform-jobs/:id", { schema: doc({ tags, summary: "Edit a listed job", body: PlatformJobUpdateSchema }) }, async (req) => {
    const { u, j } = await listedJob(req);
    if (!["draft", "open"].includes(j.status)) throw badRequest("Only draft or open jobs can be edited");
    const b = parse(PlatformJobUpdateSchema, req.body);
    const fields: Record<string, unknown> = {};
    for (const [k, col] of Object.entries(COLS)) if ((b as any)[k] !== undefined) fields[col] = (b as any)[k];
    const merged = { ...j, ...fields };
    if (merged.exp_max < merged.exp_min) throw badRequest("Maximum experience is below minimum");
    if (j.status === "open") {
      const p = problemsFor(merged);
      if (p.length) throw unprocessable("An open job must stay complete", p);
    }
    await db.begin(async (tx) => {
      if (Object.keys(fields).length) await tx`UPDATE jobs SET ${tx(fields as any)}, updated_at = now() WHERE id = ${j.id}`;
      await setLists(tx, j.id, b.locationIds, b.skillIds, b.requiredCertIds);
      const before = Object.fromEntries(Object.keys(fields).map((f) => [f, j[f]]));
      await audit(tx, u.id, "platform_job.update", "job", j.id, before, fields);
    });
    return { ok: true };
  });

  app.post("/admin/platform-jobs/:id/publish", { schema: doc({ tags, summary: "Publish a listed job; open for 60 days" }) }, async (req) => {
    const { u, j } = await listedJob(req);
    if (j.status !== "draft") throw badRequest("Only drafts can be published");
    const p = problemsFor(j);
    if (p.length) throw unprocessable("This job cannot be published yet", p);
    await db`UPDATE jobs SET status = 'open', published_at = now(), expires_at = now() + ${LIMITS.jobAutoCloseDays + " days"}::interval, updated_at = now() WHERE id = ${j.id}`;
    await audit(db, u.id, "platform_job.publish", "job", j.id, { status: "draft" }, { status: "open" });
    return { ok: true };
  });

  app.post("/admin/platform-jobs/:id/renew", { schema: doc({ tags, summary: "Keep a listed job open another 60 days, or reopen a closed one" }) }, async (req) => {
    const { u, j } = await listedJob(req);
    if (!["open", "auto_closed", "finalized"].includes(j.status)) throw badRequest("Only open or closed jobs can be renewed");
    await db`UPDATE jobs SET status = 'open', finalized_at = NULL, expires_at = now() + ${LIMITS.jobAutoCloseDays + " days"}::interval, updated_at = now() WHERE id = ${j.id}`;
    await audit(db, u.id, "platform_job.renew", "job", j.id, { status: j.status, expiresAt: j.expires_at }, { status: "open" });
    return { ok: true };
  });

  app.post("/admin/platform-jobs/:id/close", { schema: doc({ tags, summary: "Close a listed job (the employer has filled it or taken it down)", body: JobFinalizeSchema }) }, async (req) => {
    const { u, j } = await listedJob(req);
    if (j.status !== "open") throw badRequest("Only open jobs can be closed");
    await db`UPDATE jobs SET status = 'finalized', finalized_at = now(), updated_at = now() WHERE id = ${j.id}`;
    await audit(db, u.id, "platform_job.close", "job", j.id, { status: j.status }, { status: "finalized" });
    return { ok: true };
  });

  app.delete("/admin/platform-jobs/:id", { schema: doc({ tags, summary: "Delete a listed job" }) }, async (req) => {
    const { u, j } = await listedJob(req);
    await db`UPDATE jobs SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE id = ${j.id}`;
    await audit(db, u.id, "platform_job.delete", "job", j.id, { status: j.status }, { status: "deleted" });
    return { ok: true };
  });
}
