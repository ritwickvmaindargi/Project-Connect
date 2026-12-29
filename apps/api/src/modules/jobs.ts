import type { FastifyInstance } from "fastify";
import { JobDraftSchema, JobFinalizeSchema, JobSearchSchema, JobUpdateSchema, LIMITS, publishProblems } from "@connect/shared";
import { config } from "../config.js";
import type { Db } from "../db/index.js";
import { audit } from "../lib/audit.js";
import { requireAdult, requireUser } from "../lib/auth.js";
import { memberRole, requireCompanyRole, requireVerifiedCompany } from "../lib/company.js";
import { badRequest, notFound, unprocessable } from "../lib/errors.js";
import { skillFits } from "../lib/fit.js";
import { companyStaff, notify, notifyQueued } from "../lib/notify.js";
import { publicReplyScore, replyScores } from "../lib/reply-score.js";
import { loadRejections } from "../lib/rejections.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["jobs"];
const ACTIVE = ["applied", "viewed", "shortlisted", "interview"];
const TERMS_FIELDS = ["salary_min", "salary_max", "currency", "pay_period", "visa_sponsorship", "hiring_foreigners"] as const;

const COLS: Record<string, string> = {
  title: "title", roleId: "role_id", description: "description", workMode: "work_mode", employmentType: "employment_type",
  expMin: "exp_min", expMax: "exp_max", openings: "openings", salaryMin: "salary_min", salaryMax: "salary_max", currency: "currency",
  payPeriod: "pay_period", visaSponsorship: "visa_sponsorship", hiringForeigners: "hiring_foreigners", relocationSupport: "relocation_support",
  hiringType: "hiring_type", clientName: "client_name", clientCompanyId: "client_company_id",
};

export async function loadJob(db: Db, id: string): Promise<any> {
  const [j] = await db<any[]>`
    SELECT j.*, c.is_platform, c.name AS company_name, c.type AS company_type, c.verification_status AS company_verification, c.logo_url, c.status AS company_status,
           r.name AS role_name, cc.name AS client_company_name, cc.logo_url AS client_logo_url, cc.verification_status AS client_verification
    FROM jobs j JOIN companies c ON c.id = j.company_id JOIN roles r ON r.id = j.role_id
    LEFT JOIN companies cc ON cc.id = j.client_company_id WHERE j.id = ${id}`;
  return j ?? null;
}

export function jobView(j: any, extra: Record<string, unknown> = {}) {
  return {
    id: j.id,
    company: { id: j.company_id, name: j.company_name, type: j.company_type, verified: j.company_verification === "verified", logoUrl: j.logo_url },
    title: j.title,
    // Jobs the platform lists itself: the employer is named by text and people apply on the employer's site.
    listedByPlatform: !!j.is_platform,
    employerName: j.is_platform ? j.employer_name : null,
    role: { id: j.role_id, name: j.role_name },
    description: j.description,
    locations: j.locations ?? [],
    skills: j.skills ?? [],
    requiredCertifications: j.required_certs ?? [], // must-haves: applicants need these on their profile
    workMode: j.work_mode,
    employmentType: j.employment_type,
    experience: { min: j.exp_min, max: j.exp_max },
    openings: j.openings,
    salary: { min: j.salary_min, max: j.salary_max, currency: j.currency, period: j.pay_period },
    visaSponsorship: j.visa_sponsorship,
    hiringForeigners: j.hiring_foreigners,
    relocationSupport: j.relocation_support,
    hiringType: j.hiring_type, // COM-07: shown to applicants for agency jobs
    clientName: j.client_company_name ?? j.client_name,
    // A3: the client company an agency tagged, linked from the job.
    clientCompany: j.client_company_id
      ? { id: j.client_company_id, name: j.client_company_name ?? j.client_name, logoUrl: j.client_logo_url ?? null, verified: j.client_verification ? j.client_verification === "verified" : undefined }
      : null,
    status: j.status,
    publishedAt: j.published_at,
    expiresAt: j.expires_at,
    finalizedAt: j.finalized_at,
    hiredCount: j.hired_count,
    termsUpdatedAt: j.terms_updated_at, // JOB-06 "Updated on" marker
    createdAt: j.created_at,
    ...extra,
  };
}

export async function withLists(db: Db, jobs: any[]) {
  if (!jobs.length) return jobs;
  const ids = jobs.map((j) => j.id);
  const locs = await db`SELECT jl.job_id, l.id, l.name, l.state, l.country FROM job_locations jl JOIN locations l ON l.id = jl.location_id WHERE jl.job_id = ANY(${ids}::uuid[]) ORDER BY l.name`;
  const skills = await db`SELECT js.job_id, s.id, s.name FROM job_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_id = ANY(${ids}::uuid[]) ORDER BY s.name`;
  const certs = await db`SELECT jr.job_id, cc.id, cc.name, cc.issuer FROM job_required_certs jr JOIN cert_catalog cc ON cc.id = jr.catalog_id WHERE jr.job_id = ANY(${ids}::uuid[]) ORDER BY cc.name`;
  for (const j of jobs) {
    j.locations = locs.filter((l) => l.job_id === j.id).map((l) => ({ id: l.id, name: l.name, state: l.state, country: l.country }));
    j.skills = skills.filter((s) => s.job_id === j.id).map((s) => ({ id: s.id, name: s.name }));
    j.required_certs = certs.filter((c) => c.job_id === j.id).map((c) => ({ id: c.id, name: c.name, issuer: c.issuer }));
  }
  return jobs;
}

/**
 * Must-have certifications (Phase 3) the user lacks for a job: no certification on their profile linked to that
 * list entry, or only expired ones (Q7).
 */
export async function missingCerts(db: Db, userId: string, jobId: string) {
  // Courses: a published course linked to the certification is offered as a way to get it.
  return db<{ id: number; name: string; issuer: string; courseId: string | null }[]>`
    SELECT cc.id, cc.name, cc.issuer,
      (SELECT co.id FROM courses co WHERE co.cert_catalog_id = cc.id AND co.status = 'published' ORDER BY co.published_at LIMIT 1) AS "courseId"
    FROM job_required_certs jr JOIN cert_catalog cc ON cc.id = jr.catalog_id
    WHERE jr.job_id = ${jobId} AND NOT EXISTS (
      SELECT 1 FROM certifications c WHERE c.user_id = ${userId} AND c.catalog_id = jr.catalog_id AND (c.expires_on IS NULL OR c.expires_on >= current_date))
    ORDER BY cc.name`;
}

export async function setLists(db: Db, jobId: string, locationIds?: number[], skillIds?: number[], certIds?: number[]) {
  if (certIds) {
    const ids = [...new Set(certIds)];
    if (ids.length > LIMITS.requiredCertsMax) throw badRequest(`Choose at most ${LIMITS.requiredCertsMax} must-have certifications`);
    const valid = ids.length ? await db`SELECT id FROM cert_catalog WHERE id = ANY(${ids}) AND active` : [];
    if (valid.length !== ids.length) throw badRequest("Unknown certification");
    await db`DELETE FROM job_required_certs WHERE job_id = ${jobId}`;
    if (ids.length) await db`INSERT INTO job_required_certs ${db(ids.map((catalog_id) => ({ job_id: jobId, catalog_id })))}`;
  }
  if (locationIds) {
    const ids = [...new Set(locationIds)];
    const valid = await db`SELECT id FROM locations WHERE id = ANY(${ids}) AND active`;
    if (valid.length !== ids.length) throw badRequest("Unknown location");
    await db`DELETE FROM job_locations WHERE job_id = ${jobId}`;
    await db`INSERT INTO job_locations ${db(ids.map((location_id) => ({ job_id: jobId, location_id })))}`;
  }
  if (skillIds) {
    const ids = [...new Set(skillIds)];
    const valid = ids.length ? await db`SELECT id FROM skills WHERE id = ANY(${ids}) AND active` : [];
    if (valid.length !== ids.length) throw badRequest("Unknown skill");
    await db`DELETE FROM job_skills WHERE job_id = ${jobId}`;
    if (ids.length) await db`INSERT INTO job_skills ${db(ids.map((skill_id) => ({ job_id: jobId, skill_id })))}`;
  }
}

export function problemsFor(j: any) {
  const p = publishProblems(
    { salaryMin: j.salary_min, salaryMax: j.salary_max, currency: j.currency, payPeriod: j.pay_period, visaSponsorship: j.visa_sponsorship,
      hiringForeigners: j.hiring_foreigners, hiringType: j.hiring_type, expMin: j.exp_min, expMax: j.exp_max },
    { isAgency: j.company_type === "agency", salaryMaxRatio: config.salaryMaxRatio, payOptional: !!j.is_platform },
  );
  if (j.is_platform && !j.employer_name) p.push({ field: "employerName", message: "Name the employer" });
  if (j.is_platform && !j.apply_url) p.push({ field: "applyUrl", message: "Add the link to apply on the employer's site" });
  return p;
}

/** How long a "went to the employer's site" record shows on a listed job, the same as an application (APP-03). */
const CLICK_DAYS = `${LIMITS.applicationExpiryDays} days`;

/** Closes active applications of a job with the given final status and notifies the applicants (JOB-04, JOB-05, A1). */
export async function closeApplications(db: Db, jobId: string, status: "position_finalized" | "job_removed", actorId: string | null, text: string, type: "job_finalized" | "job_deleted", tell: (...args: Parameters<typeof notifyQueued>) => Promise<unknown> = notify) {
  const apps = await db<{ id: string; user_id: string }[]>`
    UPDATE applications SET status = ${status}, updated_at = now() WHERE job_id = ${jobId} AND status = ANY(${ACTIVE}) RETURNING id, user_id`;
  if (apps.length) {
    await db`INSERT INTO application_status_history ${db(apps.map((a) => ({ application_id: a.id, status, changed_by: actorId })))}`;
    await tell(db, apps.map((a) => a.user_id), type, { text, link: `/jobs/${jobId}`, jobId });
  }
  return apps.length;
}

/**
 * A3: an agency may tag the client company of a job it posts on behalf of a client. The client must be another
 * active company on the platform; its name is stored as the job's client name.
 */
async function checkClientCompany(db: Db, agency: { id: string; type: string }, hiringType: string | null | undefined, clientCompanyId: string | null | undefined) {
  if (!clientCompanyId) return null;
  if (agency.type !== "agency" || hiringType !== "on_behalf_of_client") throw badRequest("Only agency jobs on behalf of a client can tag a client company");
  if (clientCompanyId === agency.id) throw badRequest("An agency cannot tag itself as the client");
  const [c] = await db<{ id: string; name: string }[]>`SELECT id, name FROM companies WHERE id = ${clientCompanyId} AND status = 'active'`;
  if (!c) throw badRequest("Unknown client company");
  return c;
}

/** A3: tells the tagged client company's Admins and Owners that an agency is advertising a job for them. */
async function notifyClient(db: Db, j: { id: string; title: string; company_name: string; client_company_id: string | null }) {
  if (!j.client_company_id) return;
  await notify(db, await companyStaff(db, j.client_company_id, "admin"), "agency_job_tagged", {
    text: `${j.company_name} posted "${j.title}" on behalf of your company.`, link: `/jobs/${j.id}`, jobId: j.id, companyId: j.client_company_id,
  });
}

export default async function jobRoutes(app: FastifyInstance) {
  const db = app.db;

  async function staffJob(req: any) {
    const u = requireUser(req);
    const j = await loadJob(db, params(req.params));
    if (!j || j.status === "deleted") throw notFound("Job");
    const { company } = await requireCompanyRole(db, u, j.company_id, "recruiter");
    return { u, j, company };
  }

  app.post("/companies/:id/jobs", { schema: doc({ tags, summary: "Create a job draft (Recruiter+, JOB-01)", body: JobDraftSchema }) }, async (req, reply) => {
    const u = requireUser(req);
    const companyId = params(req.params);
    const { company } = await requireCompanyRole(db, u, companyId, "recruiter");
    const b = parse(JobDraftSchema, req.body);
    const [role] = await db`SELECT 1 FROM roles WHERE id = ${b.roleId} AND active`;
    if (!role) throw badRequest("Unknown role");
    const [pol] = await db`SELECT * FROM company_policies WHERE company_id = ${companyId}`;
    const client = await checkClientCompany(db, company, b.hiringType, b.clientCompanyId);
    const id = await db.begin(async (tx) => {
      const [j] = await tx<{ id: string }[]>`
        INSERT INTO jobs (company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max, openings,
          salary_min, salary_max, currency, pay_period, visa_sponsorship, hiring_foreigners, relocation_support, hiring_type, client_name, client_company_id)
        VALUES (${companyId}, ${u.id}, ${b.title}, ${b.roleId}, ${b.description}, ${b.workMode}, ${b.employmentType}, ${b.expMin}, ${b.expMax}, ${b.openings},
          ${b.salaryMin}, ${b.salaryMax}, ${b.currency}, ${b.payPeriod},
          ${b.visaSponsorship ?? pol?.default_visa_sponsorship ?? null}, ${b.hiringForeigners ?? pol?.default_hiring_foreigners ?? null},
          ${b.relocationSupport ?? pol?.relocation_support ?? null},
          ${company.type === "agency" ? b.hiringType ?? null : "direct"}, ${b.hiringType === "on_behalf_of_client" ? client?.name ?? b.clientName ?? null : null}, ${client?.id ?? null})
        RETURNING id`;
      await setLists(tx, j.id, b.locationIds, b.skillIds, b.requiredCertIds);
      await audit(tx, u.id, "job.create", "job", j.id, null, b);
      return j.id;
    });
    reply.code(201);
    return { id };
  });

  app.patch("/jobs/:id", { schema: doc({ tags, summary: "Edit a draft or open job; salary/visa changes are logged (JOB-06)", body: JobUpdateSchema }) }, async (req) => {
    const { u, j, company } = await staffJob(req);
    if (!["draft", "open"].includes(j.status)) throw badRequest("Only draft or open jobs can be edited");
    const b = parse(JobUpdateSchema, req.body);
    const fields: Record<string, unknown> = {};
    for (const [k, col] of Object.entries(COLS)) if ((b as any)[k] !== undefined) fields[col] = (b as any)[k];
    if (company.type !== "agency") delete fields.hiring_type;
    const mergedType = (fields.hiring_type ?? j.hiring_type) as string | null;
    if (mergedType !== "on_behalf_of_client") {
      // Direct hires have no client.
      if (j.client_company_id || fields.client_company_id) fields.client_company_id = null;
      if (j.client_name || fields.client_name) fields.client_name = null;
    } else if (fields.client_company_id) {
      const client = await checkClientCompany(db, company, mergedType, fields.client_company_id as string);
      fields.client_name = client!.name;
    }
    const merged = { ...j, ...fields };
    if (merged.exp_max < merged.exp_min) throw badRequest("Maximum experience is below minimum");
    if (j.status === "open") {
      const p = problemsFor(merged);
      if (p.length) throw unprocessable("An open job must keep a valid salary range and visa fields", p);
    }
    const termsChanged = j.status === "open" && TERMS_FIELDS.some((f) => f in fields && String(fields[f]) !== String(j[f]));
    await db.begin(async (tx) => {
      if (Object.keys(fields).length) {
        await tx`UPDATE jobs SET ${tx(fields as any)}, updated_at = now() ${termsChanged ? tx`, terms_updated_at = now()` : tx``} WHERE id = ${j.id}`;
      }
      await setLists(tx, j.id, b.locationIds, b.skillIds, b.requiredCertIds);
      const before = Object.fromEntries(Object.keys(fields).map((f) => [f, j[f]]));
      await audit(tx, u.id, termsChanged ? "job.update_terms" : "job.update", "job", j.id, before, fields);
      if (j.status === "open" && fields.client_company_id && fields.client_company_id !== j.client_company_id) {
        await notifyClient(tx, { ...j, client_company_id: fields.client_company_id as string });
      }
    });
    return { ok: true, termsUpdated: termsChanged };
  });

  app.post("/jobs/:id/publish", { schema: doc({ tags, summary: "Publish a draft. Blocked without salary range and visa fields (JOB-02)" }) }, async (req) => {
    const { u, j, company } = await staffJob(req);
    requireVerifiedCompany(company);
    if (j.status !== "draft") throw badRequest("Only drafts can be published");
    const p = problemsFor(j);
    if (p.length) throw unprocessable("This job cannot be published yet", p);
    await db.begin(async (tx) => {
      await tx`UPDATE jobs SET status = 'open', published_at = now(), expires_at = now() + ${LIMITS.jobAutoCloseDays + " days"}::interval, updated_at = now() WHERE id = ${j.id}`;
      await audit(tx, u.id, "job.publish", "job", j.id, { status: "draft" }, { status: "open" });
      await notifyClient(tx, j);
    });
    return { ok: true };
  });

  app.post("/jobs/:id/renew", { schema: doc({ tags, summary: "Keep an open job open for another 60 days, or reopen an auto-closed one (A1)" }) }, async (req) => {
    const { u, j, company } = await staffJob(req);
    requireVerifiedCompany(company);
    if (!["open", "auto_closed"].includes(j.status)) throw badRequest("Only open or auto-closed jobs can be renewed");
    await db`UPDATE jobs SET status = 'open', expires_at = now() + ${LIMITS.jobAutoCloseDays + " days"}::interval, updated_at = now() WHERE id = ${j.id}`;
    await audit(db, u.id, "job.renew", "job", j.id, { status: j.status, expiresAt: j.expires_at }, { status: "open" });
    return { ok: true };
  });

  app.post("/jobs/:id/finalize", { schema: doc({ tags, summary: "Mark the position finalized; removed from search, applicants notified (JOB-04)", body: JobFinalizeSchema }) }, async (req) => {
    const { u, j } = await staffJob(req);
    if (!["open", "auto_closed"].includes(j.status)) throw badRequest("Only open jobs can be finalized");
    const b = parse(JobFinalizeSchema, req.body);
    const n = await db.begin(async (tx) => {
      await tx`UPDATE jobs SET status = 'finalized', finalized_at = now(), hired_count = ${b.hiredCount ?? null}, updated_at = now() WHERE id = ${j.id}`;
      await audit(tx, u.id, "job.finalize", "job", j.id, { status: j.status }, { status: "finalized", hiredCount: b.hiredCount ?? null });
      return closeApplications(tx, j.id, "position_finalized", u.id, `The position "${j.title}" at ${j.company_name} has been finalized.`, "job_finalized");
    });
    return { ok: true, applicantsNotified: n };
  });

  app.delete("/jobs/:id", { schema: doc({ tags, summary: "Soft-delete a job; applicants see Job removed (JOB-05)" }) }, async (req) => {
    const { u, j } = await staffJob(req);
    const n = await db.begin(async (tx) => {
      await tx`UPDATE jobs SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE id = ${j.id}`;
      await audit(tx, u.id, "job.delete", "job", j.id, { status: j.status }, { status: "deleted" });
      return closeApplications(tx, j.id, "job_removed", u.id, `The job "${j.title}" at ${j.company_name} was removed by the company.`, "job_deleted");
    });
    return { ok: true, applicantsNotified: n };
  });

  app.get("/jobs/:id", { schema: doc({ tags, summary: "Job detail with company policies and the viewer's application timeline (JOB-07, APP-05)", auth: false }) }, async (req) => {
    const id = params(req.params);
    const j = await loadJob(db, id);
    if (!j) throw notFound("Job");
    const viewer = req.user;
    const role = viewer ? await memberRole(db, j.company_id, viewer.id) : null;
    // Listed jobs are managed by platform admins from the console.
    const isStaff = j.is_platform ? viewer?.platformRole === "admin" : !!role && role !== "content_editor";
    let myApps: any[] = [];
    if (viewer) {
      myApps = await db`SELECT id, status, note, submitted_at, expires_at, rejection_reason FROM applications WHERE job_id = ${id} AND user_id = ${viewer.id} ORDER BY submitted_at DESC`;
    }
    // Drafts are visible only to staff. Deleted and finalized jobs stay reachable for staff and past applicants (JOB-04/05).
    if (j.status === "draft" && !isStaff) throw notFound("Job");
    if (j.status === "deleted" && !isStaff && !myApps.length) throw notFound("Job");
    if (j.company_status === "suspended" && !isStaff && !myApps.length) throw notFound("Job");
    const [pol] = await db`SELECT * FROM company_policies WHERE company_id = ${j.company_id}`;
    const [counts] = await db<{ total: number; reviewed: number }[]>`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE status NOT IN ('applied','withdrawn','expired'))::int AS reviewed FROM applications WHERE job_id = ${id}`;
    const history = myApps.length
      ? await db`SELECT application_id, status, changed_at FROM application_status_history WHERE application_id = ANY(${myApps.map((a) => a.id)}::uuid[]) ORDER BY changed_at`
      : [];
    const rejections = await loadRejections(db, myApps, viewer?.id);
    await withLists(db, [j]);
    const saved = viewer ? (await db`SELECT 1 FROM saved_jobs WHERE user_id = ${viewer.id} AND job_id = ${id}`).length > 0 : false;
    let listing: Record<string, unknown> = {};
    if (j.is_platform) {
      // Visitors see the basics and a sign-up prompt; members see the full description and the employer's apply link.
      const [click] = viewer
        ? await db`SELECT last_clicked_at, expires_at FROM job_apply_clicks WHERE job_id = ${id} AND user_id = ${viewer.id} AND expires_at > now()`
        : [];
      if (!viewer) j.description = j.description.length > 280 ? j.description.slice(0, 280).trimEnd() + "…" : j.description;
      listing = {
        fromCareerBoard: j.source_id != null,
        detailsLocked: !viewer,
        applyUrl: viewer ? j.apply_url : null,
        myApplyClick: click ? { at: click.last_clicked_at, expiresAt: click.expires_at } : null,
        ...(isStaff ? { applyClicks: (await db`SELECT count(*)::int AS n FROM job_apply_clicks WHERE job_id = ${id}`)[0].n } : {}),
      };
    }
    return jobView(j, {
      ...listing,
      viewerSaved: saved,
      // Members only: staff accounts cannot apply, and a company's own team manages the job instead.
      viewerFit: viewer?.platformRole === "user" && !isStaff ? (await skillFits(db, viewer.id, [id])).get(id) ?? null : null,
      viewerMissingCertifications: viewer && j.required_certs.length ? await missingCerts(db, viewer.id, id) : [],
      policies: pol && !j.is_platform ? {
        noticePeriodDays: pol.notice_period_days, buyoutAllowed: pol.buyout_allowed, workMode: pol.work_mode, probationMonths: pol.probation_months,
        relocationSupport: pol.relocation_support,
      } : null,
      companyReplyScore: j.is_platform ? null : publicReplyScore((await replyScores(db, [j.company_id])).get(j.company_id)),
      counters: { applications: counts.total, reviewed: counts.reviewed }, // JOB-08
      viewerRole: role,
      canManage: isStaff,
      myApplications: myApps.map((a) => ({
        id: a.id, status: a.status, note: a.note, submittedAt: a.submitted_at, expiresAt: a.expires_at,
        timeline: history.filter((h) => h.application_id === a.id).map((h) => ({ status: h.status, at: h.changed_at })),
        rejection: rejections.get(a.id) ?? null,
      })),
    });
  });

  app.get("/jobs", { schema: doc({ tags, summary: "Search open jobs (SRCH-01, SRCH-02)", query: JobSearchSchema, auth: false }) }, async (req) => {
    const q = parse(JobSearchSchema, req.query);
    const offset = (q.page - 1) * q.pageSize;
    const where = db`
      j.status = 'open' AND c.status = 'active' AND c.verification_status = 'verified'
      ${q.locationId ? db`AND EXISTS (SELECT 1 FROM job_locations jl WHERE jl.job_id = j.id AND jl.location_id = ${q.locationId})` : db``}
      ${q.roleId ? db`AND j.role_id = ${q.roleId}` : db``}
      ${q.workMode ? db`AND j.work_mode = ${q.workMode}` : db``}
      ${q.employmentType ? db`AND j.employment_type = ${q.employmentType}` : db``}
      ${q.experience != null ? db`AND j.exp_min <= ${q.experience} AND j.exp_max >= ${q.experience}` : db``}
      ${q.minSalary ? db`AND j.salary_max >= ${q.minSalary}` : db``}
      ${q.visaSponsorship ? db`AND j.visa_sponsorship = ${q.visaSponsorship === "true"}` : db``}
      ${q.hiringForeigners ? db`AND j.hiring_foreigners = ${q.hiringForeigners === "true"}` : db``}
      ${q.postedWithinDays ? db`AND j.published_at >= now() - ${q.postedWithinDays + " days"}::interval` : db``}
      ${q.companyId ? db`AND j.company_id = ${q.companyId}` : db``}
      ${q.listedBy === "platform" ? db`AND c.is_platform` : q.listedBy === "companies" ? db`AND NOT c.is_platform` : db``}
      ${q.q ? db`AND (j.search @@ websearch_to_tsquery('english', ${q.q}) OR j.title ILIKE ${"%" + q.q + "%"} OR c.name ILIKE ${"%" + q.q + "%"} OR j.employer_name ILIKE ${"%" + q.q + "%"})` : db``}`;
    const rows = await db`
      SELECT j.*, c.is_platform, c.name AS company_name, c.type AS company_type, c.verification_status AS company_verification, c.logo_url, r.name AS role_name,
             count(*) OVER()::int AS total
      FROM jobs j JOIN companies c ON c.id = j.company_id JOIN roles r ON r.id = j.role_id
      WHERE ${where}
      ORDER BY ${q.sort === "salary" ? db`j.salary_max DESC, j.published_at DESC` : db`j.published_at DESC`}
      LIMIT ${q.pageSize} OFFSET ${offset}`;
    await withLists(db, rows);
    const replies = await replyScores(db, rows.filter((r) => !r.is_platform).map((r) => r.company_id));
    const savedIds = new Set<string>();
    if (req.user && rows.length) {
      for (const r of await db`SELECT job_id FROM saved_jobs WHERE user_id = ${req.user.id} AND job_id = ANY(${rows.map((r) => r.id)}::uuid[])`) savedIds.add(r.job_id);
    }
    const fits = req.user?.platformRole === "user" ? await skillFits(db, req.user.id, rows.map((r) => r.id)) : null;
    return {
      total: rows[0]?.total ?? 0,
      page: q.page,
      pageSize: q.pageSize,
      items: rows.map((j) => {
        const v = jobView(j);
        return { ...v, description: v.description.slice(0, 280), viewerSaved: savedIds.has(j.id), companyReplyScore: publicReplyScore(replies.get(j.company_id)), viewerFit: fits?.get(j.id) ?? null };
      }),
    };
  });

  app.get("/companies/:id/jobs", { schema: doc({ tags, summary: "A company's jobs: open jobs for everyone, all jobs for its recruiters", auth: false }) }, async (req) => {
    const id = params(req.params);
    const role = req.user ? await memberRole(db, id, req.user.id) : null;
    const isStaff = !!role && role !== "content_editor";
    const rows = await db`
      SELECT j.*, c.is_platform, c.name AS company_name, c.type AS company_type, c.verification_status AS company_verification, c.logo_url, r.name AS role_name,
        (SELECT count(*)::int FROM applications a WHERE a.job_id = j.id AND a.status = ANY(${ACTIVE})) AS active_applications,
        (SELECT count(*)::int FROM applications a WHERE a.job_id = j.id AND a.status = 'applied') AS new_applications
      FROM jobs j JOIN companies c ON c.id = j.company_id JOIN roles r ON r.id = j.role_id
      WHERE j.company_id = ${id} ${isStaff ? db`AND j.status <> 'deleted'` : db`AND j.status = 'open'`}
      ORDER BY j.created_at DESC`;
    await withLists(db, rows);
    return rows.map((j) => jobView(j, isStaff ? { activeApplications: j.active_applications, newApplications: j.new_applications } : {}));
  });

  app.post("/jobs/:id/apply-click", { schema: doc({ tags, summary: "Go to the employer's site to apply for a job listed by the platform; records the visit" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const j = await loadJob(db, id);
    requireAdult(u); // 18 or over to apply, on the employer's site too (21 Dec)
    if (!j || !j.is_platform || j.status !== "open" || !j.apply_url) throw badRequest("This job is not open for applications");
    // Must-have certifications apply to listed jobs too (Ritwick, 20 Dec).
    const missing = await missingCerts(db, u.id, id);
    if (missing.length) {
      throw unprocessable(`This job needs ${missing.map((c) => c.name).join(" and ")} on your profile`,
        missing.map((c) => ({ field: "certifications", message: `Add ${c.name} (${c.issuer}) to your profile` })));
    }
    await db`
      INSERT INTO job_apply_clicks (job_id, user_id, expires_at) VALUES (${id}, ${u.id}, now() + ${CLICK_DAYS}::interval)
      ON CONFLICT (job_id, user_id) DO UPDATE SET clicks = job_apply_clicks.clicks + 1, last_clicked_at = now(), expires_at = now() + ${CLICK_DAYS}::interval`;
    return { applyUrl: j.apply_url };
  });
}
