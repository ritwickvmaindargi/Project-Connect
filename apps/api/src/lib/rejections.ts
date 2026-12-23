import { LIMITS, REJECTION_REASON_MESSAGES, type RejectionReason } from "@connect/shared";
import type { Db } from "../db/index.js";
import { badRequest } from "./errors.js";

export interface Rejection { reason: RejectionReason; skillIds: number[] }

/** Published courses that teach a skill and that this person has not already passed. Free courses first. */
async function coursesForSkills(db: Db, userId: string, skillIds: number[]) {
  if (!skillIds.length) return [];
  return db`
    SELECT c.id, c.title, c.price_inr, array_agg(cs.skill_id) AS skill_ids
    FROM courses c JOIN course_skills cs ON cs.course_id = c.id
    WHERE c.status = 'published' AND cs.skill_id = ANY(${skillIds}::int[])
      AND NOT EXISTS (SELECT 1 FROM course_badges b WHERE b.course_id = c.id AND b.user_id = ${userId} AND b.revoked_at IS NULL AND b.expires_at > now())
    GROUP BY c.id ORDER BY count(*) DESC, (c.price_inr = 0) DESC, c.published_at DESC, c.id`;
}

/** Checks a rejection against the job and the applications it will close. */
export async function checkRejection(db: Db, jobId: string, r: Rejection, statuses: string[]) {
  if (r.reason === "interview" && statuses.some((s) => s !== "interview")) throw badRequest("Use the interview reason only for people who reached the Interview stage");
  if (!r.skillIds.length) return;
  // People are only told about skills the job asked for. A job that lists none may name any skill.
  const listed = (await db`SELECT skill_id FROM job_skills WHERE job_id = ${jobId}`).map((s) => s.skill_id as number);
  if (listed.length) {
    if (r.skillIds.some((id) => !listed.includes(id))) throw badRequest("Choose skills that this job asks for");
  } else if ((await db`SELECT id FROM skills WHERE id = ANY(${r.skillIds}::int[])`).length !== r.skillIds.length) throw badRequest("Unknown skill");
}

export async function saveRejection(db: Db, applicationId: string, r: Rejection) {
  await db`UPDATE applications SET rejection_reason = ${r.reason} WHERE id = ${applicationId}`;
  if (r.skillIds.length) await db`INSERT INTO application_missing_skills ${db(r.skillIds.map((skill_id) => ({ application_id: applicationId, skill_id })))} ON CONFLICT DO NOTHING`;
}

/** The notification and email the applicant gets: outcome, reason, missing skills and a course when one fits. */
export async function rejectionMessage(db: Db, userId: string, r: Rejection, title: string, company: string) {
  const names = r.skillIds.length ? (await db`SELECT name FROM skills WHERE id = ANY(${r.skillIds}::int[]) ORDER BY name`).map((s) => s.name as string) : [];
  const [course] = await coursesForSkills(db, userId, r.skillIds);
  return `Your application for ${title} at ${company} was not successful this time. ${REJECTION_REASON_MESSAGES[r.reason]}`
    + (names.length ? ` Skills to work on: ${names.join(", ")}.` : "")
    + (course ? ` The Cohort course "${course.title}" can help.` : "");
}

/**
 * Rejection details by application id. Recruiters see the reason and skills; with `learnerId` (the applicant viewing
 * their own applications) each one also lists courses that teach the missing skills.
 */
export async function loadRejections(db: Db, apps: any[], learnerId?: string) {
  const out = new Map<string, any>();
  const rejected = apps.filter((a) => a.status === "rejected" && a.rejection_reason);
  if (!rejected.length) return out;
  const skills = await db`
    SELECT m.application_id, s.id, s.name FROM application_missing_skills m JOIN skills s ON s.id = m.skill_id
    WHERE m.application_id = ANY(${rejected.map((a) => a.id)}::uuid[]) ORDER BY s.name`;
  const courses = learnerId ? await coursesForSkills(db, learnerId, [...new Set(skills.map((s) => s.id as number))]) : [];
  for (const a of rejected) {
    const mine = skills.filter((s) => s.application_id === a.id).map((s) => ({ id: s.id as number, name: s.name as string }));
    out.set(a.id, {
      reason: a.rejection_reason,
      skills: mine,
      ...(learnerId ? {
        courses: courses.map((c) => ({ id: c.id, title: c.title, priceInr: c.price_inr, skills: mine.filter((s) => c.skill_ids.includes(s.id)).map((s) => s.name) }))
          .filter((c) => c.skills.length).sort((x, y) => y.skills.length - x.skills.length).slice(0, LIMITS.rejectionCoursesMax),
      } : {}),
    });
  }
  return out;
}
