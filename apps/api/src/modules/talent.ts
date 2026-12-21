import type { FastifyInstance } from "fastify";
import { CandidateSearchSchema, EXPERIENCE_LEVEL_INFO, InviteAnswerSchema, InviteCreateSchema, LIMITS } from "@connect/shared";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { audit } from "../lib/audit.js";
import { requireAdult, requireUser, requireVerified } from "../lib/auth.js";
import { requireCompanyRole, requireVerifiedCompany } from "../lib/company.js";
import { badRequest, conflict, forbidden, notFound, tooMany } from "../lib/errors.js";
import { companyStaff, notify } from "../lib/notify.js";
import { canSeeOpenToWork } from "../lib/profile.js";
import { findBadLanguage } from "../lib/textfilter.js";
import { doc, params, parse } from "../lib/validate.js";

/**
 * Find candidates (19 Dec 2026, Ritwick): Owners, Admins and Recruiters of a verified company search people who
 * marked themselves Open to work, filtered by region, position, certification and experience level, and invite them
 * for an interview. The Open to work privacy rule (EMP-06, D10) still applies: nobody sees people who currently work
 * at one of their own companies. Guesses TS1-TS8 in docs/DECISIONS.md.
 */
const tags = ["talent"];
const CompanyQuery = z.object({ companyId: z.string().uuid() });
const InviteParams = z.object({ id: z.string().uuid(), inviteId: z.string().uuid() });

/** An invite nobody answered in time reads as "expired". */
const inviteStatus = (i: any): string => (i.status === "pending" && new Date(i.expires_at) <= new Date() ? "expired" : i.status);

/** Start of today in India time (limits are per India calendar day, P3). */
const todayStart = (db: Db) => db`(date_trunc('day', now() AT TIME ZONE ${LIMITS.postDayTimeZone}) AT TIME ZONE ${LIMITS.postDayTimeZone})`;

/** Companies the viewer belongs to or currently works at: their people are never shown (D10). */
const viewerCompanies = (db: Db, viewerId: string) => db`
  SELECT company_id FROM company_members WHERE user_id = ${viewerId}
  UNION
  SELECT company_id FROM employment_entries WHERE user_id = ${viewerId} AND is_current AND status <> 'rejected'
    AND exit_status NOT IN ('verified','not_verified')`;

/** Days of work experience, overlapping jobs counted once (rejected entries ignored). */
const experienceDays = (db: Db) => db`(
  SELECT coalesce(sum(upper(r) - lower(r)), 0)::int FROM unnest((
    SELECT range_agg(daterange(e.start_date, greatest(e.start_date, coalesce(e.end_date, e.exit_end_date, current_date)), '[]'))
    FROM employment_entries e WHERE e.user_id = p.user_id AND e.status <> 'rejected'
  )) AS r)`;

export default async function talentRoutes(app: FastifyInstance) {
  const db = app.db;

  /** Recruiter-or-above of a verified, active company. */
  async function recruiterOf(user: ReturnType<typeof requireUser>, companyId: string) {
    const r = await requireCompanyRole(db, user, companyId, "recruiter");
    requireVerifiedCompany(r.company);
    return r;
  }

  app.get("/talent/candidates", {
    schema: doc({ tags, summary: "Search people who are Open to work, by region, position, certification and experience level", query: CandidateSearchSchema }),
  }, async (req) => {
    const u = requireUser(req);
    const q = parse(CandidateSearchSchema, req.query);
    const { company } = await recruiterOf(u, q.companyId);
    const certIds = q.certIds ?? [];
    const lvl = q.level ? EXPERIENCE_LEVEL_INFO[q.level] : null;
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
    const rows = await db`
      WITH mine AS (${viewerCompanies(db, u.id)}),
      cand AS (
        SELECT p.*, coalesce(r.name, p.custom_role) AS role_name, l.name AS location_name, l.country AS location_country,
          ${experienceDays(db)} AS exp_days
        FROM employee_profiles p JOIN users us ON us.id = p.user_id
        LEFT JOIN roles r ON r.id = p.primary_role_id LEFT JOIN locations l ON l.id = p.location_id
        WHERE p.open_to_work AND us.status = 'active' AND us.platform_role = 'user' AND p.user_id <> ${u.id}
          AND us.adult_confirmed_at IS NOT NULL -- only people who confirmed they are 18 or over (21 Dec)
          AND NOT EXISTS (SELECT 1 FROM employment_entries e WHERE e.user_id = p.user_id AND e.is_current AND e.status <> 'rejected'
                          AND e.exit_status NOT IN ('verified','not_verified') AND e.company_id IN (SELECT company_id FROM mine))
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = p.user_id AND b.kind = 'block'
                          AND ((b.blocked_type = 'user' AND b.blocked_id = ${u.id}) OR (b.blocked_type = 'company' AND b.blocked_id = ${company.id})))
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${u.id} AND b.blocked_type = 'user' AND b.blocked_id = p.user_id AND b.kind = 'block')
          ${q.locationId ? db`AND (${q.locationId} = ANY(p.otw_location_ids) OR p.location_id = ${q.locationId})` : db``}
          ${q.country ? db`AND (l.country = ${q.country} OR EXISTS (SELECT 1 FROM locations ol WHERE ol.id = ANY(p.otw_location_ids) AND ol.country = ${q.country}))` : db``}
          ${q.roleId ? db`AND (${q.roleId} = ANY(p.otw_role_ids) OR p.primary_role_id = ${q.roleId})` : db``}
          ${certIds.length ? db`AND (SELECT count(DISTINCT c.catalog_id) FROM certifications c WHERE c.user_id = p.user_id AND c.catalog_id = ANY(${certIds}::int[])
                                     AND (c.expires_on IS NULL OR c.expires_on >= current_date)) = ${certIds.length}` : db``}
          ${like ? db`AND (p.name ILIKE ${like} OR p.headline ILIKE ${like}
                          OR EXISTS (SELECT 1 FROM profile_skills ps JOIN skills s ON s.id = ps.skill_id WHERE ps.user_id = p.user_id AND s.name ILIKE ${like}))` : db``}
      )
      SELECT cand.*, count(*) OVER ()::int AS total,
        (SELECT count(*)::int FROM employment_entries e WHERE e.user_id = cand.user_id AND e.status = 'verified') AS verified_jobs,
        (SELECT count(*)::int FROM employment_entries e WHERE e.user_id = cand.user_id AND e.status <> 'rejected') AS all_jobs
      FROM cand
      WHERE true
        ${q.level === "student" ? db`AND career_stage = 'student'` : db``}
        ${q.level === "fresher" ? db`AND career_stage = 'fresher'` : db``}
        ${lvl?.minYears != null ? db`AND career_stage = 'working' AND exp_days >= ${Math.round(lvl.minYears * 365.25)}` : db``}
        ${lvl?.maxYears != null ? db`AND exp_days < ${Math.round(lvl.maxYears * 365.25)}` : db``}
      ORDER BY verified_jobs DESC, updated_at DESC, name
      LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;

    const ids = rows.map((r) => r.user_id as string);
    const roleIds = [...new Set(rows.flatMap((r) => r.otw_role_ids as number[]))];
    const locIds = [...new Set(rows.flatMap((r) => r.otw_location_ids as number[]))];
    const [roles, locs, certs, skills, current, invites] = ids.length
      ? await Promise.all([
          roleIds.length ? db`SELECT id, name FROM roles WHERE id = ANY(${roleIds})` : [],
          locIds.length ? db`SELECT id, name, country FROM locations WHERE id = ANY(${locIds})` : [],
          db`SELECT user_id, catalog_id, name, issuer, (expires_on IS NOT NULL AND expires_on < current_date) AS expired, course_badge_id
             FROM certifications WHERE user_id = ANY(${ids}::uuid[]) ORDER BY issued_on DESC`,
          db`SELECT ps.user_id, s.name FROM profile_skills ps JOIN skills s ON s.id = ps.skill_id WHERE ps.user_id = ANY(${ids}::uuid[]) ORDER BY s.name`,
          db`SELECT DISTINCT ON (e.user_id) e.user_id, e.title, e.status, c.id AS company_id, c.name AS company_name
             FROM employment_entries e JOIN companies c ON c.id = e.company_id
             WHERE e.user_id = ANY(${ids}::uuid[]) AND e.is_current AND e.status <> 'rejected' AND e.exit_status NOT IN ('verified','not_verified')
             ORDER BY e.user_id, e.start_date DESC`,
          db`SELECT DISTINCT ON (candidate_id) candidate_id, id, status, expires_at, created_at FROM interview_invites
             WHERE company_id = ${company.id} AND candidate_id = ANY(${ids}::uuid[]) ORDER BY candidate_id, created_at DESC`,
        ])
      : [[], [], [], [], [], []];
    const byId = <T extends Record<string, any>>(list: readonly T[], key = "user_id") => {
      const m = new Map<string, T[]>();
      for (const x of list) m.set(x[key], [...(m.get(x[key]) ?? []), x]);
      return m;
    };
    const certMap = byId(certs), skillMap = byId(skills), curMap = byId(current), invMap = byId(invites, "candidate_id");
    return {
      total: rows[0]?.total ?? 0,
      page: q.page,
      pageSize: q.pageSize,
      items: rows.map((p) => {
        const inv = invMap.get(p.user_id)?.[0];
        const cur = curMap.get(p.user_id)?.[0];
        return {
          id: p.user_id,
          name: p.name,
          avatarUrl: p.avatar_url,
          headline: p.headline,
          location: p.location_id ? { id: p.location_id, name: p.location_name, country: p.location_country } : null,
          primaryRole: p.role_name ? { id: p.primary_role_id, name: p.role_name } : null,
          industry: p.industry,
          careerStage: p.career_stage,
          experienceYears: p.career_stage === "working" ? Math.floor((p.exp_days / 365.25) * 10) / 10 : 0,
          verifiedWorkHistory: { verified: p.verified_jobs, total: p.all_jobs },
          currentJob: cur ? { title: cur.title, verified: cur.status === "verified", company: { id: cur.company_id, name: cur.company_name } } : null,
          openToWork: {
            roles: roles.filter((r: any) => p.otw_role_ids.includes(r.id)).map((r: any) => ({ id: r.id, name: r.name })),
            locations: locs.filter((l: any) => p.otw_location_ids.includes(l.id)).map((l: any) => ({ id: l.id, name: l.name, country: l.country })),
          },
          certifications: (certMap.get(p.user_id) ?? []).filter((c) => !c.expired).map((c) => ({
            catalogId: c.catalog_id, name: c.name, issuer: c.issuer, viaCourse: !!c.course_badge_id, matches: certIds.includes(c.catalog_id),
          })),
          skills: (skillMap.get(p.user_id) ?? []).slice(0, 8).map((s) => s.name),
          invite: inv ? { id: inv.id, status: inviteStatus(inv), sentAt: inv.created_at } : null,
        };
      }),
    };
  });

  app.post("/talent/invites", {
    schema: doc({ tags, summary: "Invite an Open to work person for an interview", body: InviteCreateSchema }),
  }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(InviteCreateSchema, req.body);
    const { company } = await recruiterOf(u, b.companyId);
    if (b.candidateId === u.id) throw badRequest("You cannot invite yourself");
    const [p] = await db`SELECT p.user_id, p.name, p.open_to_work AND us.adult_confirmed_at IS NOT NULL AS open_to_work FROM employee_profiles p JOIN users us ON us.id = p.user_id
      WHERE p.user_id = ${b.candidateId} AND us.status = 'active' AND us.platform_role = 'user'`;
    if (!p) throw notFound("Person");
    // Same rule as search: only people who are Open to work and whom this recruiter may see as such.
    if (!p.open_to_work || !(await canSeeOpenToWork(db, u.id, p.user_id))) throw forbidden("This person is not open to work, or you cannot see their status");
    const [blocked] = await db`SELECT 1 FROM blocks WHERE kind = 'block' AND (
        (blocker_user_id = ${p.user_id} AND ((blocked_type = 'user' AND blocked_id = ${u.id}) OR (blocked_type = 'company' AND blocked_id = ${company.id})))
        OR (blocker_user_id = ${u.id} AND blocked_type = 'user' AND blocked_id = ${p.user_id}))`;
    if (blocked) throw forbidden("You cannot invite this person");
    let job: any = null;
    if (b.jobId) {
      [job] = await db`SELECT id, title, status FROM jobs WHERE id = ${b.jobId} AND company_id = ${company.id}`;
      if (!job || job.status !== "open") throw badRequest("Choose one of this company's open jobs, or none", [{ field: "jobId", message: "Not an open job of this company" }]);
    }
    if (findBadLanguage(b.message)) {
      await audit(db, u.id, "content.filtered", "company", company.id, null, { rule: "bad_language", kind: "interview_invite" });
      const msg = "Please remove the offensive language. Keep invitations professional and respectful.";
      throw badRequest(msg, [{ field: "message", message: msg }]);
    }
    const inv = await db.begin(async (tx) => {
      // Serialise invites from one recruiter so the daily limit holds under double clicks.
      await tx`SELECT pg_advisory_xact_lock(hashtext(${`invite:${u.id}`}))`;
      const [open] = await tx`SELECT 1 FROM interview_invites WHERE company_id = ${company.id} AND candidate_id = ${p.user_id} AND status = 'pending' AND expires_at > now()`;
      if (open) throw conflict(`${p.name} already has an open invitation from ${company.name}`);
      const [declined] = await tx`SELECT answered_at FROM interview_invites WHERE company_id = ${company.id} AND candidate_id = ${p.user_id} AND status = 'declined'
        AND answered_at > now() - make_interval(days => ${LIMITS.reinviteAfterDays}) ORDER BY answered_at DESC LIMIT 1`;
      if (declined) throw conflict(`${p.name} said no thanks recently. ${company.name} can invite them again ${LIMITS.reinviteAfterDays} days after their answer.`);
      const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM interview_invites WHERE invited_by = ${u.id} AND created_at >= ${todayStart(tx)}`;
      if (n >= LIMITS.invitesPerDay) throw tooMany(`You can send up to ${LIMITS.invitesPerDay} interview invitations a day. Try again tomorrow.`);
      const [row] = await tx`INSERT INTO interview_invites (company_id, candidate_id, invited_by, job_id, message, expires_at)
        VALUES (${company.id}, ${p.user_id}, ${u.id}, ${job?.id ?? null}, ${b.message}, now() + make_interval(days => ${LIMITS.inviteExpiryDays})) RETURNING *`;
      await notify(tx, [p.user_id], "interview_invite", {
        text: `${company.name} invited you for an interview${job ? ` for ${job.title}` : ""}. Reply within ${LIMITS.inviteExpiryDays} days.`,
        link: "/invites", inviteId: row.id, companyId: company.id, celebrate: "interview",
      });
      return row;
    });
    reply.code(201);
    return { id: inv.id, status: inv.status, expiresAt: inv.expires_at };
  });

  // ---- The candidate's side ------------------------------------------------------------------
  app.get("/me/invites", { schema: doc({ tags, summary: "Interview invitations I received, newest first" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`
      SELECT i.*, c.name AS company_name, c.logo_url, c.verification_status, c.type AS company_type, j.title AS job_title, j.status AS job_status,
        ip.name AS inviter_name
      FROM interview_invites i JOIN companies c ON c.id = i.company_id
      LEFT JOIN jobs j ON j.id = i.job_id LEFT JOIN employee_profiles ip ON ip.user_id = i.invited_by
      WHERE i.candidate_id = ${u.id} AND i.status <> 'withdrawn'
      ORDER BY i.created_at DESC LIMIT 200`;
    return rows.map((i) => ({
      id: i.id,
      status: inviteStatus(i),
      company: { id: i.company_id, name: i.company_name, logoUrl: i.logo_url, verified: i.verification_status === "verified", type: i.company_type },
      job: i.job_id ? { id: i.job_id, title: i.job_title, open: i.job_status === "open" } : null,
      invitedBy: i.inviter_name ?? null,
      message: i.message,
      reply: i.reply,
      sentAt: i.created_at,
      expiresAt: i.expires_at,
      answeredAt: i.answered_at,
    }));
  });

  app.post("/me/invites/:id/answer", {
    schema: doc({ tags, summary: "Accept or decline an interview invitation. Accepting shares my email and phone with the company.", body: InviteAnswerSchema }),
  }, async (req) => {
    const u = requireVerified(req);
    const id = params(req.params);
    const b = parse(InviteAnswerSchema, req.body);
    if (b.accept) requireAdult(u); // an interview is a step toward a job: 18 or over (21 Dec)
    if (b.reply && findBadLanguage(b.reply)) throw badRequest("Please remove the offensive language.", [{ field: "reply", message: "Please remove the offensive language." }]);
    return db.begin(async (tx) => {
      const [i] = await tx`SELECT i.*, c.name AS company_name, p.name AS person FROM interview_invites i JOIN companies c ON c.id = i.company_id
        JOIN employee_profiles p ON p.user_id = i.candidate_id WHERE i.id = ${id} AND i.candidate_id = ${u.id} FOR UPDATE OF i`;
      if (!i || i.status === "withdrawn") throw notFound("Invitation");
      const st = inviteStatus(i);
      if (st === "expired") throw conflict("This invitation has expired");
      if (st !== "pending") throw conflict("You already answered this invitation");
      const status = b.accept ? "accepted" : "declined";
      await tx`UPDATE interview_invites SET status = ${status}, reply = ${b.reply || null}, answered_at = now() WHERE id = ${id}`;
      const to = i.invited_by ? [i.invited_by] : await companyStaff(tx, i.company_id, "recruiter");
      await notify(tx, to, "interview_invite_answered", {
        text: b.accept
          ? `${i.person} accepted ${i.company_name}'s interview invitation. Their contact details are on the Invitations tab.`
          : `${i.person} declined ${i.company_name}'s interview invitation.`,
        link: `/companies/${i.company_id}/manage?tab=invites`, inviteId: id,
      });
      return { ok: true, status };
    });
  });

  // ---- The company's side --------------------------------------------------------------------
  app.get("/companies/:id/invites", { schema: doc({ tags, summary: "Interview invitations this company sent, newest first" }) }, async (req) => {
    const u = requireUser(req);
    const companyId = params(req.params);
    await requireCompanyRole(db, u, companyId, "recruiter");
    const rows = await db`
      SELECT i.*, p.name AS person, p.headline, p.avatar_url, us.email, p.phone, us.status AS user_status, j.title AS job_title, ip.name AS inviter_name
      FROM interview_invites i JOIN employee_profiles p ON p.user_id = i.candidate_id JOIN users us ON us.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id LEFT JOIN employee_profiles ip ON ip.user_id = i.invited_by
      WHERE i.company_id = ${companyId}
      ORDER BY i.created_at DESC LIMIT 300`;
    return rows.map((i) => {
      const status = inviteStatus(i);
      return {
        id: i.id,
        status,
        candidate: { id: i.candidate_id, name: i.person, headline: i.headline, avatarUrl: i.avatar_url, deleted: i.user_status === "deleted" },
        // Contact details only once the person accepts (EMP-08 spirit: they choose to share).
        contact: status === "accepted" && i.user_status === "active" ? { email: i.email, phone: i.phone } : null,
        job: i.job_id ? { id: i.job_id, title: i.job_title } : null,
        invitedBy: i.inviter_name ?? null,
        invitedByMe: i.invited_by === u.id,
        message: i.message,
        reply: i.reply,
        sentAt: i.created_at,
        expiresAt: i.expires_at,
        answeredAt: i.answered_at,
      };
    });
  });

  app.post("/companies/:id/invites/:inviteId/withdraw", { schema: doc({ tags, summary: "Withdraw an unanswered interview invitation" }) }, async (req) => {
    const u = requireUser(req);
    const { id: companyId, inviteId } = parse(InviteParams, req.params);
    await requireCompanyRole(db, u, companyId, "recruiter");
    const [i] = await db`UPDATE interview_invites SET status = 'withdrawn', answered_at = now()
      WHERE id = ${inviteId} AND company_id = ${companyId} AND status = 'pending' AND expires_at > now() RETURNING id`;
    if (!i) throw conflict("Only an unanswered invitation can be withdrawn");
    return { ok: true };
  });

  // How many invitations this recruiter has left today (shown on the search page).
  app.get("/talent/quota", { schema: doc({ tags, summary: "Interview invitations I can still send today", query: CompanyQuery }) }, async (req) => {
    const u = requireUser(req);
    const { companyId } = parse(CompanyQuery, req.query);
    await recruiterOf(u, companyId);
    const [{ n }] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM interview_invites WHERE invited_by = ${u.id} AND created_at >= ${todayStart(db)}`;
    return { used: n, limit: LIMITS.invitesPerDay, left: Math.max(0, LIMITS.invitesPerDay - n) };
  });
}
