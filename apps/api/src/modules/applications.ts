import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApplicationStatusChangeSchema, ApplySchema, BulkRejectSchema, LABELS, LIMITS } from "@connect/shared";
import type { Db } from "../db/index.js";
import { requireAdult, requireUser, requireVerified } from "../lib/auth.js";
import { memberRole, requireCompanyRole } from "../lib/company.js";
import { badRequest, conflict, forbidden, notFound, unprocessable } from "../lib/errors.js";
import { companyStaff, notify } from "../lib/notify.js";
import { applicationReferrals, notifyReferrerOfHire, referralForApply } from "../lib/referrals.js";
import { buildProfile, profileGaps } from "../lib/profile.js";
import { checkRejection, loadRejections, rejectionMessage, saveRejection, type Rejection } from "../lib/rejections.js";
import { doc, params, parse } from "../lib/validate.js";
import { loadJob, missingCerts } from "./jobs.js";

const tags = ["applications"];
const ACTIVE = ["applied", "viewed", "shortlisted", "interview"];
const expiryInterval = `${LIMITS.applicationExpiryDays} days`;

/** Allowed recruiter moves (APP-04). Shortlisted and Interview restart the 30-day timer (A2). */
const NEXT: Record<string, string[]> = {
  applied: ["viewed", "shortlisted", "interview", "hired", "rejected"],
  viewed: ["shortlisted", "interview", "hired", "rejected"],
  shortlisted: ["interview", "hired", "rejected"],
  interview: ["hired", "rejected"],
};

async function setStatus(db: Db, app: { id: string; user_id: string; status: string }, status: string, actorId: string | null, job: { id: string; title: string; company_name: string }, rejection?: Rejection) {
  const restart = status === "shortlisted" || status === "interview";
  await db`UPDATE applications SET status = ${status}, updated_at = now()
           ${restart ? db`, expires_at = now() + ${expiryInterval}::interval, expiry_warned_at = NULL` : db``}
           WHERE id = ${app.id}`;
  await db`INSERT INTO application_status_history (application_id, status, changed_by) VALUES (${app.id}, ${status}, ${actorId})`;
  if (rejection) await saveRejection(db, app.id, rejection);
  await notify(db, [app.user_id], "application_status_changed", {
    text: rejection ? await rejectionMessage(db, app.user_id, rejection, job.title, job.company_name) : statusMessage(status, job.title, job.company_name),
    link: `/jobs/${job.id}`, applicationId: app.id, status,
    ...(status === "shortlisted" || status === "interview" || status === "hired" ? { celebrate: status } : {}),
  });
  if (status === "hired") await notifyReferrerOfHire(db, app.id, job);
}

/** Applicant-facing wording. Good news (shortlisted, interview, hired) is congratulatory. */
export function statusMessage(status: string, title: string, company: string) {
  switch (status) {
    case "shortlisted":
      return `Congratulations! You've been shortlisted for ${title} at ${company}. The team will be in touch about next steps.`;
    case "interview":
      return `Congratulations! ${company} would like to interview you for ${title}. Look out for details from their team.`;
    case "hired":
      return `Congratulations! ${company} has hired you as ${title}. Wishing you a great start in your new role.`;
    default:
      return `Your application for ${title} at ${company} is now ${LABELS.applicationStatus[status as keyof typeof LABELS.applicationStatus] ?? status}.`;
  }
}

function appView(a: any, history: any[] = [], rejections?: Map<string, any>) {
  return {
    id: a.id, jobId: a.job_id, userId: a.user_id, status: a.status, note: a.note, submittedAt: a.submitted_at, expiresAt: a.expires_at, updatedAt: a.updated_at,
    timeline: history.filter((h) => h.application_id === a.id).map((h) => ({ status: h.status, at: h.changed_at })),
    rejection: rejections?.get(a.id) ?? null, // null too for rejections made before reasons were required
  };
}

export default async function applicationRoutes(app: FastifyInstance) {
  const db = app.db;

  app.post("/jobs/:id/apply", {
    schema: doc({ tags, summary: "Apply with the profile as resume plus an optional note (APP-01, APP-02)", body: ApplySchema }),
    config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
  }, async (req, reply) => {
    const u = requireAdult(requireVerified(req));
    const jobId = params(req.params);
    const b = parse(ApplySchema, req.body);
    const job = await loadJob(db, jobId);
    if (!job || job.status !== "open" || job.company_status !== "active") throw badRequest("This job is not open for applications");
    if (!job.is_platform && job.company_verification !== "verified") throw badRequest("This job is not open for applications");
    if (job.is_platform) throw badRequest("Apply for this job on the employer's site");
    if (await memberRole(db, job.company_id, u.id)) throw forbidden("Members of the hiring company cannot apply to its jobs");
    const gaps = await profileGaps(db, u.id);
    if (gaps.length) throw unprocessable("Complete your profile before applying", gaps.map((message) => ({ field: "profile", message })));
    // Phase 3: must-have certifications must be on the profile (and not expired) before applying.
    const missing = await missingCerts(db, u.id, jobId);
    if (missing.length) {
      throw unprocessable(`This job needs ${missing.map((c) => c.name).join(" and ")} on your profile`,
        missing.map((c) => ({ field: "certifications", message: `Add ${c.name} (${c.issuer}) to your profile` })));
    }
    // A7 (17 Dec): recruiters see the applicant's latest profile (see GET /applications/:id). The snapshot is kept
    // only as a record of what was sent; it carries contact details for the hiring company (D8).
    const snapshot = await buildProfile(db, u.id, { viewerId: null, includeContact: true });
    try {
      const id = await db.begin(async (tx) => {
        const referral = await referralForApply(tx, u.id, jobId);
        const [a] = await tx<{ id: string }[]>`
          INSERT INTO applications (job_id, user_id, note, profile_snapshot, expires_at, referral_id)
          VALUES (${jobId}, ${u.id}, ${b.note ?? null}, ${tx.json(snapshot as any)}, now() + ${expiryInterval}::interval, ${referral?.id ?? null}) RETURNING id`;
        await tx`INSERT INTO application_status_history (application_id, status, changed_by) VALUES (${a.id}, 'applied', ${u.id})`;
        await notify(tx, await companyStaff(tx, job.company_id, "recruiter"), "application_received", {
          text: `${snapshot?.name} applied for ${job.title}${referral ? `, referred by ${referral.referrer_name}, a verified employee` : ""}.`, link: `/companies/${job.company_id}/manage/jobs/${jobId}`, applicationId: a.id, jobId,
        });
        return a.id;
      });
      reply.code(201);
      return { id };
    } catch (e: any) {
      if (e?.code === "23505") throw conflict("You have already applied to this job");
      throw e;
    }
  });

  app.get("/me/applications", { schema: doc({ tags, summary: "My applications with status timelines (APP-05)" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`
      SELECT a.*, j.title, j.status AS job_status, j.company_id, c.name AS company_name, c.verification_status
      FROM applications a JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id
      WHERE a.user_id = ${u.id} ORDER BY a.submitted_at DESC`;
    const history = rows.length ? await db`SELECT application_id, status, changed_at FROM application_status_history WHERE application_id = ANY(${rows.map((r) => r.id)}::uuid[]) ORDER BY changed_at` : [];
    const rejections = await loadRejections(db, rows, u.id);
    const referrals = await applicationReferrals(db, rows.map((a) => a.id));
    return rows.map((a) => ({
      ...appView(a, history, rejections),
      referral: referrals.get(a.id) ?? null,
      job: { id: a.job_id, title: a.title, status: a.job_status, company: { id: a.company_id, name: a.company_name, verified: a.verification_status === "verified" } },
    }));
  });

  app.post("/applications/:id/withdraw", { schema: doc({ tags, summary: "Withdraw my application (APP-02)" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const [a] = await db`SELECT * FROM applications WHERE id = ${id} AND user_id = ${u.id}`;
    if (!a) throw notFound("Application");
    if (!ACTIVE.includes(a.status)) throw badRequest("This application is no longer active");
    await db.begin(async (tx) => {
      await tx`UPDATE applications SET status = 'withdrawn', updated_at = now() WHERE id = ${id}`;
      await tx`INSERT INTO application_status_history (application_id, status, changed_by) VALUES (${id}, 'withdrawn', ${u.id})`;
    });
    return { ok: true };
  });

  // ---- Recruiter side (APP-06, APP-08: Recruiter+ of the hiring company only) ----------------
  app.get("/jobs/:id/applications", {
    schema: doc({ tags, summary: "Applicants for a job, active by default (APP-06)", query: z.object({ status: z.string().optional(), q: z.string().optional() }) }),
  }, async (req) => {
    const u = requireUser(req);
    const jobId = params(req.params);
    const job = await loadJob(db, jobId);
    if (!job) throw notFound("Job");
    await requireCompanyRole(db, u, job.company_id, "recruiter");
    const q = parse(z.object({ status: z.string().max(40).optional(), q: z.string().trim().max(100).optional() }), req.query);
    const statuses = q.status === "all" ? null : q.status ? q.status.split(",") : ACTIVE;
    // A7: list lines show the applicant's current role and job, not the ones they had when applying.
    const rows = await db`
      SELECT a.*, p.name, p.headline, p.career_stage,
        CASE WHEN p.primary_role_id IS NOT NULL THEN json_build_object('id', r.id, 'name', r.name)
             WHEN p.custom_role IS NOT NULL THEN json_build_object('id', null, 'name', p.custom_role, 'custom', true) END AS primary_role,
        (SELECT json_build_object('title', e.title, 'company', json_build_object('id', c.id, 'name', c.name))
           FROM employment_entries e JOIN companies c ON c.id = e.company_id
           WHERE e.user_id = a.user_id AND e.is_current AND e.status <> 'rejected' AND e.exit_status NOT IN ('verified','not_verified')
           ORDER BY e.start_date DESC LIMIT 1) AS current_job
      FROM applications a JOIN employee_profiles p ON p.user_id = a.user_id LEFT JOIN roles r ON r.id = p.primary_role_id
      WHERE a.job_id = ${jobId} ${statuses ? db`AND a.status = ANY(${statuses})` : db``}
      ${q.q ? db`AND (p.name ILIKE ${"%" + q.q + "%"} OR p.headline ILIKE ${"%" + q.q + "%"})` : db``}
      ORDER BY a.submitted_at DESC`;
    const [counts] = await db`
      SELECT count(*) FILTER (WHERE status = ANY(${ACTIVE}))::int AS active, count(*)::int AS total FROM applications WHERE job_id = ${jobId}`;
    const rejections = await loadRejections(db, rows);
    const referrals = await applicationReferrals(db, rows.map((a) => a.id));
    return {
      counts,
      items: rows.map((a) => ({
        ...appView(a, [], rejections), referral: referrals.get(a.id) ?? null, name: a.name, headline: a.headline,
        profile: { primaryRole: a.primary_role ?? null, currentJob: a.career_stage === "fresher" ? null : a.current_job ?? null, isFresher: a.career_stage === "fresher" },
      })),
    };
  });

  app.get("/applications/:id", { schema: doc({ tags, summary: "Application detail. A recruiter opening it marks it Viewed (APP-06)" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const [a] = await db<any[]>`SELECT * FROM applications WHERE id = ${id}`;
    if (!a) throw notFound("Application");
    const job = await loadJob(db, a.job_id);
    if (a.user_id !== u.id) {
      await requireCompanyRole(db, u, job.company_id, "recruiter");
      if (a.status === "applied") {
        await db.begin((tx) => setStatus(tx, a, "viewed", u.id, job));
        a.status = "viewed";
      }
    }
    const history = await db`SELECT application_id, status, changed_at FROM application_status_history WHERE application_id = ${id} ORDER BY changed_at`;
    // A7 (17 Dec): the latest profile, not the one at apply time. Contact details are shared with the hiring
    // company because the person applied (D8), unless the account has since been deleted (D13).
    const latest = await buildProfile(db, a.user_id, { viewerId: u.id, includeContact: true });
    const profile = latest && latest.deleted ? { ...latest, contact: null } : latest;
    const rejections = await loadRejections(db, [a], a.user_id === u.id ? u.id : undefined);
    const jobSkills = await db`SELECT s.id, s.name FROM job_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_id = ${job.id} ORDER BY s.name`;
    const referral = (await applicationReferrals(db, [a.id])).get(a.id) ?? null;
    return { ...appView(a, history, rejections), referral, job: { id: job.id, title: job.title, companyId: job.company_id, companyName: job.company_name, status: job.status, skills: jobSkills }, profile };
  });

  app.post("/applications/:id/status", { schema: doc({ tags, summary: "Change status (Recruiter+). Shortlisted/Interview restart the 30-day timer. Rejecting needs a reason, which the applicant sees", body: ApplicationStatusChangeSchema }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const b = parse(ApplicationStatusChangeSchema, req.body);
    const [a] = await db<any[]>`SELECT * FROM applications WHERE id = ${id}`;
    if (!a) throw notFound("Application");
    const job = await loadJob(db, a.job_id);
    await requireCompanyRole(db, u, job.company_id, "recruiter");
    if (!NEXT[a.status]?.includes(b.status)) throw badRequest(`Cannot move from ${a.status} to ${b.status}`);
    const rejection = b.status === "rejected" ? { reason: b.reason!, skillIds: b.skillIds } : undefined;
    if (rejection) await checkRejection(db, job.id, rejection, [a.status]);
    await db.begin((tx) => setStatus(tx, a, b.status, u.id, job, rejection));
    return { ok: true };
  });

  app.post("/jobs/:id/applications/bulk-reject", { schema: doc({ tags, summary: "Reject several applications at once with one reason, which the applicants see (APP-06)", body: BulkRejectSchema }) }, async (req) => {
    const u = requireUser(req);
    const jobId = params(req.params);
    const job = await loadJob(db, jobId);
    if (!job) throw notFound("Job");
    await requireCompanyRole(db, u, job.company_id, "recruiter");
    const b = parse(BulkRejectSchema, req.body);
    const apps = await db`SELECT * FROM applications WHERE job_id = ${jobId} AND id = ANY(${b.applicationIds}::uuid[]) AND status = ANY(${ACTIVE})`;
    const rejection = { reason: b.reason, skillIds: b.skillIds };
    await checkRejection(db, jobId, rejection, apps.map((a) => a.status));
    await db.begin(async (tx) => {
      for (const a of apps) await setStatus(tx, a as any, "rejected", u.id, job, rejection);
    });
    return { ok: true, rejected: apps.length };
  });
}
