import { scoreBand } from "@connect/shared";
import type { Db } from "../db/index.js";
import { HttpError } from "./errors.js";
import { profileRecommendations } from "../modules/recommendations.js";

/** Companies where the user currently works (any non-rejected current entry). */
export async function currentEmployerIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db<{ company_id: string }[]>`
    SELECT DISTINCT company_id FROM employment_entries
    WHERE user_id = ${userId} AND is_current AND status <> 'rejected' AND exit_status NOT IN ('verified','not_verified')`;
  return rows.map((r) => r.company_id);
}

/**
 * EMP-06 / acceptance criterion "Open to work privacy": visible to the person, and to Recruiter-or-above
 * members of verified companies, except anyone who is a member of, or currently works at, one of the
 * person's current employers.
 */
export async function canSeeOpenToWork(db: Db, viewerId: string | null, targetId: string): Promise<boolean> {
  if (!viewerId) return false;
  if (viewerId === targetId) return true;
  const [r] = await db<{ recruiter: boolean; conflict: boolean }[]>`
    WITH target_cos AS (
      SELECT company_id FROM employment_entries
      WHERE user_id = ${targetId} AND is_current AND status <> 'rejected' AND exit_status NOT IN ('verified','not_verified')
    )
    SELECT
      EXISTS (SELECT 1 FROM company_members m JOIN companies c ON c.id = m.company_id
              WHERE m.user_id = ${viewerId} AND m.role IN ('owner','admin','recruiter')
                AND c.verification_status = 'verified' AND c.status = 'active') AS recruiter,
      EXISTS (SELECT 1 FROM company_members m WHERE m.user_id = ${viewerId} AND m.company_id IN (SELECT company_id FROM target_cos))
      OR EXISTS (SELECT 1 FROM employment_entries e WHERE e.user_id = ${viewerId} AND e.is_current AND e.status <> 'rejected'
                 AND e.exit_status NOT IN ('verified','not_verified') AND e.company_id IN (SELECT company_id FROM target_cos)) AS conflict`;
  return !!r?.recruiter && !r.conflict;
}

function entryView(e: any, includePrivate: boolean) {
  return {
    id: e.id,
    company: { id: e.company_id, name: e.company_name, verified: e.company_verification === "verified", logoUrl: e.logo_url },
    title: e.title,
    employmentType: e.employment_type,
    location: e.location,
    startDate: e.start_date,
    endDate: e.end_date,
    isCurrent: e.is_current,
    status: e.status,
    verifiedVia: e.verified_via,
    exitStatus: e.exit_status,
    exitEndDate: e.exit_end_date,
    ...(includePrivate
      ? {
          rejectionReason: e.rejection_reason,
          resubmitCount: e.resubmit_count,
          proposedTitle: e.proposed_title,
          proposedStartDate: e.proposed_start_date,
          exitProposedDate: e.exit_proposed_date,
          exitRecordedByCompany: e.exit_recorded_by_company,
          exitRequestedAt: e.exit_requested_at,
          requestedAt: e.requested_at,
        }
      : {}),
  };
}

/**
 * Work history at companies not on Cohort (21 Dec). For the person themself, each job also says whether a company
 * with that name has since joined, so they can send it there for approval.
 */
export async function loadOutsideEntries(db: Db, userId: string, self: boolean) {
  const rows = await db`
    SELECT o.*, ${self ? db`(SELECT json_build_object('id', c.id, 'name', c.name, 'verified', c.verification_status = 'verified')
                FROM companies c WHERE c.status = 'active' AND lower(c.name) = lower(o.company_name) LIMIT 1)` : db`NULL`} AS company_on_cohort
    FROM outside_employment o WHERE o.user_id = ${userId}
    ORDER BY o.is_current DESC, o.start_date DESC`;
  return rows.map((o) => ({
    id: o.id,
    companyName: o.company_name,
    title: o.title,
    employmentType: o.employment_type,
    location: o.location,
    startDate: o.start_date,
    endDate: o.end_date,
    isCurrent: o.is_current,
    status: "pending_verification" as const,
    ...(self ? { source: o.source, companyOnCohort: o.company_on_cohort ?? null } : {}),
  }));
}

export async function loadEntries(db: Db, userId: string, includeRejected: boolean) {
  return db`
    SELECT e.*, c.name AS company_name, c.verification_status AS company_verification, c.logo_url
    FROM employment_entries e JOIN companies c ON c.id = e.company_id
    WHERE e.user_id = ${userId} ${includeRejected ? db`` : db`AND e.status <> 'rejected'`}
    ORDER BY e.is_current DESC, e.start_date DESC`;
}

/**
 * Builds a profile view. `self` adds private fields (contact, rejected entries, reasons).
 * Applications (APP-01, A7) use this with includeContact so the hiring company can reach the applicant (D8).
 */
export async function buildProfile(db: Db, userId: string, opts: { viewerId: string | null; self?: boolean; includeContact?: boolean }) {
  const [p] = await db`
    SELECT p.*, u.email, u.status AS user_status, u.created_at AS joined_at,
           l.name AS location_name, r.name AS role_name
    FROM employee_profiles p JOIN users u ON u.id = p.user_id
    LEFT JOIN locations l ON l.id = p.location_id
    LEFT JOIN roles r ON r.id = p.primary_role_id
    WHERE p.user_id = ${userId}`;
  if (!p) return null;
  const self = !!opts.self;
  const skills = await db`SELECT s.id, s.name FROM profile_skills ps JOIN skills s ON s.id = ps.skill_id WHERE ps.user_id = ${userId} ORDER BY s.name`;
  const entries = await loadEntries(db, userId, self);
  const outside = await loadOutsideEntries(db, userId, self);
  const education = await db`SELECT id, institution, degree, field, start_year, end_year FROM education WHERE user_id = ${userId} ORDER BY start_year DESC`;
  const certs = await db`SELECT ce.id, ce.catalog_id, ce.name, ce.issuer, ce.issued_on, ce.expires_on, ce.credential_ref, (ce.expires_on IS NOT NULL AND ce.expires_on < current_date) AS expired,
      cb.id AS badge_id, cb.course_id, cb.verify_code, cb.score
    FROM certifications ce LEFT JOIN course_badges cb ON cb.id = ce.course_badge_id WHERE ce.user_id = ${userId} ORDER BY ce.issued_on DESC`;
  const [counts] = await db<{ followers: number; following: number }[]>`
    SELECT (SELECT count(*)::int FROM follows f JOIN users fu ON fu.id = f.follower_user_id
             WHERE f.target_type = 'user' AND f.target_id = ${userId} AND fu.platform_role = 'user') AS followers,
           (SELECT count(*)::int FROM follows f WHERE f.follower_user_id = ${userId}
             AND NOT EXISTS (SELECT 1 FROM users fu WHERE f.target_type = 'user' AND fu.id = f.target_id AND fu.platform_role <> 'user')) AS following`;

  const recs = await profileRecommendations(db, userId);
  const fresher = p.career_stage === "fresher";
  const noWork = !canHaveExperience(p.career_stage);
  // EMP-05: current job first, with company policies. EMP-07: freshers (and, 17 Dec, students) have no current-job block.
  let currentJob = null;
  const cur = entries.find((e: any) => e.is_current && e.status !== "rejected" && !["verified", "not_verified"].includes(e.exit_status));
  if (!noWork && cur) {
    const [pol] = await db`SELECT notice_period_days, buyout_allowed, work_mode FROM company_policies WHERE company_id = ${cur.company_id}`;
    currentJob = {
      ...entryView(cur, false),
      policies: pol ? { noticePeriodDays: pol.notice_period_days, buyoutAllowed: pol.buyout_allowed, workMode: pol.work_mode } : null,
    };
  }
  const showOtw = await canSeeOpenToWork(db, opts.viewerId, userId);
  let openToWork = null;
  if (showOtw) {
    const otwRoles = p.otw_role_ids.length ? await db`SELECT id, name FROM roles WHERE id = ANY(${p.otw_role_ids})` : [];
    const otwLocs = p.otw_location_ids.length ? await db`SELECT id, name FROM locations WHERE id = ANY(${p.otw_location_ids})` : [];
    openToWork = { enabled: p.open_to_work, roles: otwRoles, locations: otwLocs };
  }
  const verifiedCount = entries.filter((e: any) => e.status === "verified").length;
  return {
    id: p.user_id,
    name: p.name,
    avatarUrl: p.avatar_url,
    headline: p.headline,
    location: p.location_id ? { id: p.location_id, name: p.location_name } : null,
    industry: p.industry,
    // customRole: "my role is not listed"; primaryRole then carries it with id null so every page can show it.
    primaryRole: p.primary_role_id ? { id: p.primary_role_id, name: p.role_name } : p.custom_role ? { id: null, name: p.custom_role, custom: true } : null,
    customRole: p.custom_role ?? null,
    skills,
    summary: p.summary,
    careerStage: p.career_stage,
    isFresher: fresher,
    isStudent: p.career_stage === "student",
    currentJob,
    experience: entries.map((e: any) => entryView(e, self)),
    // 21 Dec (Ritwick): jobs at companies not on Cohort yet, shown as "Pending verification".
    outsideExperience: outside,
    // Jobs at companies not on Cohort count in the total: they are not verified (21 Dec).
    verifiedWorkHistory: { verified: verifiedCount, total: entries.filter((e: any) => e.status !== "rejected").length + outside.length },
    education: education.map((e) => ({ id: e.id, institution: e.institution, degree: e.degree, field: e.field, startYear: e.start_year, endYear: e.end_year, selfDeclared: true })),
    certifications: certs.map((c) => ({ id: c.id, catalogId: c.catalog_id, expired: c.expired, name: c.name, issuer: c.issuer, issuedOn: c.issued_on, expiresOn: c.expires_on, credentialRef: c.credential_ref,
      // Courses: a passed course is verified by the platform, not self-declared.
      selfDeclared: !c.badge_id,
      course: c.badge_id ? { badgeId: c.badge_id, courseId: c.course_id, verifyCode: c.verify_code, band: scoreBand(c.score) } : null })),
    followers: counts.followers,
    following: counts.following,
    // 17 Dec: recommendations from colleagues; the person highlights up to 4.
    recommendations: recs.count,
    highlightedRecommendations: recs.highlighted,
    openToWork, // null when the viewer may not see it
    contact: self || opts.includeContact ? { email: p.email, phone: p.phone } : null, // EMP-08
    deleted: p.user_status === "deleted",
    suspended: p.user_status === "suspended",
  };
}

/** 17 Dec (Ritwick): Freshers and Students cannot add work experience; only Working professionals can. */
export const canHaveExperience = (careerStage: string | null | undefined) => careerStage === "working";

/** Throws unless this person may add work experience (an employment entry, which creating a company also adds). */
export async function assertCanAddExperience(db: Db, userId: string) {
  const [p] = await db`SELECT career_stage FROM employee_profiles WHERE user_id = ${userId}`;
  if (p && !canHaveExperience(p.career_stage)) {
    const label = p.career_stage === "student" ? "Students" : "Freshers";
    throw new HttpError(403, "no_experience_for_stage", `${label} cannot add work experience. Change your career stage to Working professional in your profile first.`);
  }
}

/** APP-01 minimum profile: headline, role, and either one experience entry or the Fresher (or Student) label. */
export async function profileGaps(db: Db, userId: string): Promise<string[]> {
  const [p] = await db`SELECT headline, primary_role_id, custom_role, career_stage FROM employee_profiles WHERE user_id = ${userId}`;
  const gaps: string[] = [];
  if (!p?.headline) gaps.push("Add a headline");
  if (!p?.primary_role_id && !p?.custom_role) gaps.push("Choose your primary role");
  if (canHaveExperience(p?.career_stage)) {
    const [e] = await db`SELECT 1 FROM employment_entries WHERE user_id = ${userId} AND status <> 'rejected'
                         UNION ALL SELECT 1 FROM outside_employment WHERE user_id = ${userId} LIMIT 1`;
    if (!e) gaps.push("Add at least one work experience entry, or mark yourself as a Fresher or Student");
  }
  return gaps;
}
