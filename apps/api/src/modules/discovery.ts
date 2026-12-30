import type { FastifyInstance } from "fastify";
import { requireUser } from "../lib/auth.js";
import { notFound } from "../lib/errors.js";
import { skillFits } from "../lib/fit.js";
import { doc, params } from "../lib/validate.js";
import { jobView, loadJob } from "./jobs.js";
import { LABELS, type Industry } from "@connect/shared";

/** Phase 3: saved jobs (SRCH-05) and follow suggestions (FOL-03). */
export default async function discoveryRoutes(app: FastifyInstance) {
  const db = app.db;

  // ---- Saved jobs (SRCH-05) ------------------------------------------------------------------
  app.put("/me/saved-jobs/:id", { schema: doc({ tags: ["jobs"], summary: "Save a job for later" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const j = await loadJob(db, id);
    if (!j || j.status === "draft" || j.status === "deleted") throw notFound("Job");
    await db`INSERT INTO saved_jobs (user_id, job_id) VALUES (${u.id}, ${id}) ON CONFLICT DO NOTHING`;
    return { ok: true };
  });
  app.delete("/me/saved-jobs/:id", { schema: doc({ tags: ["jobs"], summary: "Remove a saved job" }) }, async (req) => {
    const u = requireUser(req);
    await db`DELETE FROM saved_jobs WHERE user_id = ${u.id} AND job_id = ${params(req.params)}`;
    return { ok: true };
  });
  app.get("/me/saved-jobs", { schema: doc({ tags: ["jobs"], summary: "My saved jobs, newest saved first. Closed jobs stay, marked by status." }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`
      SELECT j.*, c.is_platform, c.name AS company_name, c.type AS company_type, c.verification_status AS company_verification, c.logo_url, r.name AS role_name,
        s.created_at AS saved_at,
        (SELECT array_agg(l.name ORDER BY l.name) FROM job_locations jl JOIN locations l ON l.id = jl.location_id WHERE jl.job_id = j.id) AS location_names,
        (EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id AND a.user_id = ${u.id})
          OR EXISTS (SELECT 1 FROM job_apply_clicks k WHERE k.job_id = j.id AND k.user_id = ${u.id} AND k.expires_at > now())) AS applied
      FROM saved_jobs s JOIN jobs j ON j.id = s.job_id JOIN companies c ON c.id = j.company_id JOIN roles r ON r.id = j.role_id
      WHERE s.user_id = ${u.id} AND j.status <> 'deleted' AND j.status <> 'draft' AND c.status = 'active'
      ORDER BY s.created_at DESC LIMIT 200`;
    const fits = await skillFits(db, u.id, rows.map((j) => j.id));
    return rows.map((j) => {
      const v = jobView({ ...j, locations: (j.location_names ?? []).map((name: string) => ({ name })) });
      return { ...v, description: v.description.slice(0, 200), savedAt: j.saved_at, applied: j.applied, viewerSaved: true, viewerFit: fits.get(j.id) ?? null };
    });
  });

  // ---- Follow suggestions (FOL-03) -----------------------------------------------------------
  // Scored by shared companies (worked at the same place), same primary role and same industry.
  app.get("/me/suggestions", { schema: doc({ tags: ["follow"], summary: "People and companies to follow, based on role, industry and shared companies (FOL-03)" }) }, async (req) => {
    const u = requireUser(req);
    const [me] = await db`SELECT primary_role_id, industry FROM employee_profiles WHERE user_id = ${u.id}`;
    const people = await db`
      WITH my_cos AS (SELECT DISTINCT company_id FROM employment_entries WHERE user_id = ${u.id} AND status <> 'rejected'),
      cand AS (
        SELECT p.user_id, p.name, p.headline, p.avatar_url, p.primary_role_id, p.industry, coalesce(r.name, p.custom_role) AS role_name,
          (SELECT array_agg(DISTINCT c.name) FROM employment_entries e JOIN companies c ON c.id = e.company_id
            WHERE e.user_id = p.user_id AND e.status <> 'rejected' AND e.company_id IN (SELECT company_id FROM my_cos)) AS shared
        FROM employee_profiles p JOIN users us ON us.id = p.user_id LEFT JOIN roles r ON r.id = p.primary_role_id
        WHERE p.user_id <> ${u.id} AND us.status = 'active' AND us.platform_role = 'user'
          AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_user_id = ${u.id} AND f.target_type = 'user' AND f.target_id = p.user_id)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${u.id} AND b.blocked_type = 'user' AND b.blocked_id = p.user_id)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = p.user_id AND b.blocked_type = 'user' AND b.blocked_id = ${u.id} AND b.kind = 'block')
      )
      SELECT *, 3 * coalesce(array_length(shared, 1), 0)
              + CASE WHEN primary_role_id IS NOT NULL AND primary_role_id = ${me?.primary_role_id ?? null} THEN 2 ELSE 0 END
              + CASE WHEN industry IS NOT NULL AND industry = ${me?.industry ?? null} THEN 1 ELSE 0 END AS score,
        (SELECT count(*)::int FROM follows f WHERE f.target_type = 'user' AND f.target_id = cand.user_id) AS followers
      FROM cand ORDER BY score DESC, followers DESC, name LIMIT 8`;
    const companies = await db`
      SELECT c.id, c.name, c.industry, c.logo_url,
        EXISTS (SELECT 1 FROM employment_entries e WHERE e.user_id = ${u.id} AND e.company_id = c.id AND e.status <> 'rejected') AS worked_here,
        (SELECT count(*)::int FROM employment_entries e JOIN follows f ON f.target_type = 'user' AND f.target_id = e.user_id
          WHERE f.follower_user_id = ${u.id} AND e.company_id = c.id AND e.is_current AND e.status = 'verified') AS followed_staff
      FROM companies c
      WHERE c.status = 'active' AND c.verification_status = 'verified' AND NOT c.is_platform
        AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_user_id = ${u.id} AND f.target_type = 'company' AND f.target_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${u.id} AND b.blocked_type = 'company' AND b.blocked_id = c.id)
      ORDER BY (CASE WHEN EXISTS (SELECT 1 FROM employment_entries e WHERE e.user_id = ${u.id} AND e.company_id = c.id AND e.status <> 'rejected') THEN 3 ELSE 0 END)
             + (CASE WHEN c.industry = ${me?.industry ?? null} THEN 2 ELSE 0 END)
             + (SELECT count(*) FROM employment_entries e JOIN follows f ON f.target_type = 'user' AND f.target_id = e.user_id
                 WHERE f.follower_user_id = ${u.id} AND e.company_id = c.id AND e.is_current AND e.status = 'verified') DESC, c.name
      LIMIT 5`;
    return {
      people: people.filter((p) => p.score > 0).map((p) => ({
        id: p.user_id, name: p.name, headline: p.headline, avatarUrl: p.avatar_url,
        reason: p.shared?.length ? `Also worked at ${p.shared[0]}`
          : p.primary_role_id && p.primary_role_id === me?.primary_role_id ? `${p.role_name}, like you`
          : `Also in ${LABELS.industry[p.industry as Industry]}`,
      })),
      companies: companies.map((c) => ({
        id: c.id, name: c.name, logoUrl: c.logo_url,
        reason: c.worked_here ? "You work or worked here"
          : c.followed_staff ? `${c.followed_staff} ${c.followed_staff === 1 ? "person" : "people"} you follow work here`
          : c.industry === me?.industry ? `In ${LABELS.industry[c.industry as Industry]}` : "Verified company",
      })),
    };
  });
}
