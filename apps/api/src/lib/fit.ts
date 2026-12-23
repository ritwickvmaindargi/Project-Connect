import type { Db } from "../db/index.js";

export interface SkillFit {
  matched: { id: number; name: string }[];
  missing: { id: number; name: string }[];
}

/**
 * "How well do I fit?" (23 Dec, DECISIONS HF1-HF7): which of each job's skills are on the member's profile and which are not.
 * Jobs that name no skills are left out of the map. Only ever returned to the member themselves.
 */
export async function skillFits(db: Db, userId: string, jobIds: string[]): Promise<Map<string, SkillFit>> {
  const fits = new Map<string, SkillFit>();
  if (!jobIds.length) return fits;
  const rows = await db<{ job_id: string; id: number; name: string; mine: boolean }[]>`
    SELECT js.job_id, s.id, s.name, ps.skill_id IS NOT NULL AS mine
    FROM job_skills js JOIN skills s ON s.id = js.skill_id
    LEFT JOIN profile_skills ps ON ps.skill_id = s.id AND ps.user_id = ${userId}
    WHERE js.job_id = ANY(${jobIds}::uuid[]) ORDER BY s.name`;
  for (const r of rows) {
    if (!fits.has(r.job_id)) fits.set(r.job_id, { matched: [], missing: [] });
    fits.get(r.job_id)![r.mine ? "matched" : "missing"].push({ id: r.id, name: r.name });
  }
  return fits;
}
