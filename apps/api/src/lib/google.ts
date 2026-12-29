import type { PendingQuery, Row } from "postgres";
import type { Db } from "../db/index.js";

/**
 * May search engines list this person (DECISIONS GS5, GS6)? On alias `u` (users) and `ep` (employee_profiles):
 * the switch is on, they were told, their email is confirmed, and the profile has something on it.
 */
export const googleListed = (db: Db): PendingQuery<Row[]> => db`(
  u.google_listing AND u.google_listing_told_at IS NOT NULL AND u.status = 'active' AND u.platform_role = 'user' AND u.email_verified_at IS NOT NULL
  AND lower(trim(ep.name)) <> 'cohort admin'
  AND (EXISTS (SELECT 1 FROM employment_entries g WHERE g.user_id = u.id AND g.status = 'verified')
    OR EXISTS (SELECT 1 FROM outside_employment g WHERE g.user_id = u.id)
    OR EXISTS (SELECT 1 FROM education g WHERE g.user_id = u.id)
    OR EXISTS (SELECT 1 FROM certifications g WHERE g.user_id = u.id)
    OR EXISTS (SELECT 1 FROM profile_skills g WHERE g.user_id = u.id)))`;

export async function isGoogleListed(db: Db, userId: string) {
  return (await db`SELECT 1 FROM users u JOIN employee_profiles ep ON ep.user_id = u.id WHERE u.id = ${userId} AND ${googleListed(db)}`).length > 0;
}

/**
 * Posts search engines may list, on alias `p` (GS7): blogs of verified, active companies, and people's own diaries and
 * achievements while the author, and everyone tagged, is listed. Reshares (copies) and team photos are left out.
 */
export const googleListedPost = (db: Db): PendingQuery<Row[]> => db`(
  p.status = 'published' AND p.off_topic_at IS NULL AND (
    (p.type = 'blog' AND EXISTS (SELECT 1 FROM companies gc WHERE gc.id = p.author_company_id AND gc.status = 'active' AND gc.verification_status = 'verified'))
    OR (p.type IN ('diary','achievement') AND p.author_company_id IS NULL
      AND EXISTS (SELECT 1 FROM users u JOIN employee_profiles ep ON ep.user_id = u.id WHERE u.id = p.author_user_id AND ${googleListed(db)})
      AND NOT EXISTS (SELECT 1 FROM post_tags pt JOIN users u ON u.id = pt.user_id JOIN employee_profiles ep ON ep.user_id = u.id
        WHERE pt.post_id = p.id AND pt.removed_at IS NULL AND NOT ${googleListed(db)}))))`;
