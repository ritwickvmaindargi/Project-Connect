import type { FastifyInstance } from "fastify";
import { GoogleListingSchema, JobPageSchema, LIMITS, slugify } from "@connect/shared";
import type { Db } from "../db/index.js";
import { requireUser } from "../lib/auth.js";
import { notFound } from "../lib/errors.js";
import { googleListed, googleListedPost } from "../lib/google.js";
import { doc, parse } from "../lib/validate.js";
import { jobView, withLists } from "./jobs.js";

const tags = ["seo"];

/** Open jobs of active, verified companies: the same rule as the Jobs page. */
const openJobs = (db: Db) => db`jobs j JOIN companies c ON c.id = j.company_id AND c.status = 'active' AND c.verification_status = 'verified'`;

interface Named { slug: string; name: string }
interface JobPages { roles: (Named & { jobs: number })[]; cities: (Named & { jobs: number })[]; pairs: { role: Named; city: Named; jobs: number }[] }

/** Being found on Google (29 Dec, DECISIONS GS1-GS10): role and city job pages, the sitemap, and the member's switch. */
export default async function seoRoutes(app: FastifyInstance) {
  const db = app.db;

  // The same role name can exist in several industries, so pages group by name, not by id.
  async function jobPages(): Promise<JobPages> {
    const min = LIMITS.seoPageMinJobs;
    const named = (r: any) => ({ slug: slugify(r.name), name: r.name as string, jobs: r.n as number });
    const roles = await db`SELECT r.name, count(*)::int AS n FROM ${openJobs(db)} JOIN roles r ON r.id = j.role_id
      WHERE j.status = 'open' GROUP BY r.name HAVING count(*) >= ${min} ORDER BY n DESC, r.name`;
    const cities = await db`SELECT l.name, count(DISTINCT j.id)::int AS n FROM ${openJobs(db)} JOIN job_locations jl ON jl.job_id = j.id JOIN locations l ON l.id = jl.location_id
      WHERE j.status = 'open' GROUP BY l.name HAVING count(DISTINCT j.id) >= ${min} ORDER BY n DESC, l.name`;
    const pairs = await db`SELECT r.name AS role, l.name AS city, count(DISTINCT j.id)::int AS n
      FROM ${openJobs(db)} JOIN roles r ON r.id = j.role_id JOIN job_locations jl ON jl.job_id = j.id JOIN locations l ON l.id = jl.location_id
      WHERE j.status = 'open' GROUP BY r.name, l.name HAVING count(DISTINCT j.id) >= ${min} ORDER BY n DESC, r.name, l.name`;
    return {
      roles: roles.map(named), cities: cities.map(named),
      pairs: pairs.map((p) => ({ role: { slug: slugify(p.role), name: p.role }, city: { slug: slugify(p.city), name: p.city }, jobs: p.n })),
    };
  }

  app.get("/seo/job-pages", { schema: doc({ tags, summary: "Roles, cities and role + city pairs with enough open jobs for a page of their own", auth: false }) }, jobPages);

  app.get("/seo/job-page", { schema: doc({ tags, summary: "One role and/or city page: its open jobs, and facts worked out from them", query: JobPageSchema, auth: false }) }, async (req) => {
    const q = parse(JobPageSchema, req.query);
    const pick = async (table: "roles" | "locations", slug?: string) => {
      if (!slug) return null;
      const rows = (await db`SELECT id, name FROM ${db(table)}`).filter((r) => slugify(r.name) === slug);
      if (!rows.length) throw notFound("Page");
      return { slug, name: rows[0].name as string, ids: rows.map((r) => r.id as number) };
    };
    const role = await pick("roles", q.role);
    const city = await pick("locations", q.city);
    const where = db`j.status = 'open'
      ${role ? db`AND j.role_id = ANY(${role.ids}::int[])` : db``}
      ${city ? db`AND EXISTS (SELECT 1 FROM job_locations jl WHERE jl.job_id = j.id AND jl.location_id = ANY(${city.ids}::int[]))` : db``}`;
    const [f] = await db`SELECT count(*)::int AS total, count(*) FILTER (WHERE j.work_mode = 'remote')::int AS remote, count(*) FILTER (WHERE j.work_mode = 'hybrid')::int AS hybrid,
      count(*) FILTER (WHERE j.published_at > now() - interval '7 days')::int AS this_week FROM ${openJobs(db)} WHERE ${where}`;
    if (!f.total) throw notFound("Page");
    const employers = await db`SELECT coalesce(j.employer_name, c.name) AS name, count(*)::int AS jobs FROM ${openJobs(db)} WHERE ${where} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5`;
    const skills = await db`SELECT s.name, count(*)::int AS jobs FROM ${openJobs(db)} JOIN job_skills js ON js.job_id = j.id JOIN skills s ON s.id = js.skill_id
      WHERE ${where} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8`;
    const pageSize = 25;
    const rows = await db`SELECT j.*, c.is_platform, c.name AS company_name, c.type AS company_type, c.verification_status AS company_verification, c.logo_url, r.name AS role_name
      FROM ${openJobs(db)} JOIN roles r ON r.id = j.role_id WHERE ${where} ORDER BY j.published_at DESC, j.id LIMIT ${pageSize} OFFSET ${(q.page - 1) * pageSize}`;
    if (!rows.length) throw notFound("Page");
    await withLists(db, rows);
    const all = await jobPages();
    const near = role && city
      ? { cities: all.pairs.filter((p) => p.role.slug === role.slug && p.city.slug !== city.slug), roles: all.pairs.filter((p) => p.city.slug === city.slug && p.role.slug !== role.slug) }
      : { cities: role ? all.pairs.filter((p) => p.role.slug === role.slug) : [], roles: city ? all.pairs.filter((p) => p.city.slug === city.slug) : [] };
    return {
      role: role && { slug: role.slug, name: role.name }, city: city && { slug: city.slug, name: city.name },
      // Pages with only a few jobs still open from a link, but search engines are told not to list them.
      listed: f.total >= LIMITS.seoPageMinJobs,
      total: f.total, page: q.page, pageSize,
      facts: { remote: f.remote, hybrid: f.hybrid, thisWeek: f.this_week, employers, skills },
      items: rows.map((j) => ({ ...jobView(j), description: j.description.slice(0, 280) })),
      sameRoleElsewhere: near.cities.slice(0, 12), sameCityOtherRoles: near.roles.slice(0, 12),
    };
  });

  app.get("/seo/sitemap", { schema: doc({ tags, summary: "Every public page search engines may list, with its last change", auth: false }) }, async () => {
    const jobs = await db`SELECT j.id, j.title, coalesce(j.employer_name, c.name) AS company, j.updated_at AS at,
        (SELECT l.name FROM job_locations jl JOIN locations l ON l.id = jl.location_id WHERE jl.job_id = j.id ORDER BY l.name LIMIT 1) AS city
      FROM ${openJobs(db)} WHERE j.status = 'open' ORDER BY j.published_at DESC LIMIT 20000`;
    const companies = await db`SELECT id, name FROM companies WHERE status = 'active' AND verification_status = 'verified' AND NOT is_platform ORDER BY created_at LIMIT 10000`;
    const courses = await db`SELECT id, title, updated_at AS at FROM courses WHERE status = 'published' ORDER BY published_at DESC LIMIT 1000`;
    const people = await db`SELECT u.id, ep.name FROM users u JOIN employee_profiles ep ON ep.user_id = u.id WHERE ${googleListed(db)} ORDER BY u.created_at LIMIT 10000`;
    const posts = await db`SELECT p.id, p.title, coalesce(p.edited_at, p.published_at) AS at FROM posts p WHERE ${googleListedPost(db)} ORDER BY p.published_at DESC LIMIT 5000`;
    return { jobs, companies, courses, people, posts, jobPages: await jobPages() };
  });

  // ---- The member's switch (GS5, GS6) ----------------------------------------------------------
  app.get("/me/google-listing", { schema: doc({ tags: ["profile"], summary: "Whether my profile and posts may appear on Google" }) }, async (req) => {
    const u = requireUser(req);
    const [r] = await db`SELECT google_listing FROM users WHERE id = ${u.id}`;
    return { on: r.google_listing as boolean };
  });
  app.put("/me/google-listing", { schema: doc({ tags: ["profile"], summary: "Let my profile and posts appear on Google, or keep them off", body: GoogleListingSchema }) }, async (req) => {
    const u = requireUser(req);
    const { on } = parse(GoogleListingSchema, req.body);
    // Using the switch also means the member has been told.
    await db`UPDATE users SET google_listing = ${on}, google_listing_told_at = coalesce(google_listing_told_at, now()) WHERE id = ${u.id}`;
    return { on };
  });
  app.post("/me/google-listing/notice-shown", { schema: doc({ tags: ["profile"], summary: "I have seen the notice that profiles can appear on Google" }) }, async (req) => {
    const u = requireUser(req);
    await db`UPDATE users SET google_listing_told_at = now() WHERE id = ${u.id} AND google_listing_told_at IS NULL`;
    return { ok: true };
  });
}
