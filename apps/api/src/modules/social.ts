import type { FastifyInstance } from "fastify";
import type { PendingQuery, Row } from "postgres";
import { z } from "zod";
import { BlockSchema, DirectorySearchSchema, FollowSchema } from "@connect/shared";
import { config } from "../config.js";
import { requireUser, requireVerified } from "../lib/auth.js";
import { badRequest, notFound } from "../lib/errors.js";
import { notify } from "../lib/notify.js";
import { doc, parse } from "../lib/validate.js";

const TargetParams = z.object({ targetType: z.enum(["user", "company"]), targetId: z.string().uuid() });

export default async function socialRoutes(app: FastifyInstance) {
  const db = app.db;

  async function targetExists(type: "user" | "company", id: string) {
    const [r] = type === "user"
      ? await db`SELECT p.name FROM employee_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ${id} AND u.status = 'active' AND u.platform_role = 'user'`
      : await db`SELECT name FROM companies WHERE id = ${id} AND status = 'active'`;
    if (!r) throw notFound(type === "user" ? "Person" : "Company");
    return r.name as string;
  }

  // FOL-01
  app.post("/follows", { schema: doc({ tags: ["follow"], summary: "Follow a person or company (no approval step)", body: FollowSchema }), config: { rateLimit: { max: 100, timeWindow: "1 hour" } } }, async (req) => {
    const u = requireVerified(req);
    const b = parse(FollowSchema, req.body);
    if (b.targetType === "user" && b.targetId === u.id) throw badRequest("You cannot follow yourself");
    await targetExists(b.targetType, b.targetId);
    const r = await db`INSERT INTO follows (follower_user_id, target_type, target_id) VALUES (${u.id}, ${b.targetType}, ${b.targetId}) ON CONFLICT DO NOTHING`;
    if (r.count && b.targetType === "user") {
      const [me] = await db`SELECT name FROM employee_profiles WHERE user_id = ${u.id}`;
      await notify(db, [b.targetId], "new_follower", { text: `${me.name} started following you.`, link: `/people/${u.id}` });
    }
    return { ok: true };
  });
  app.delete("/follows/:targetType/:targetId", { schema: doc({ tags: ["follow"], summary: "Unfollow" }) }, async (req) => {
    const u = requireUser(req);
    const p = parse(TargetParams, req.params);
    await db`DELETE FROM follows WHERE follower_user_id = ${u.id} AND target_type = ${p.targetType} AND target_id = ${p.targetId}`;
    return { ok: true };
  });
  app.get("/follows/:targetType/:targetId/followers", { schema: doc({ tags: ["follow"], summary: "Followers of a person or company", auth: false }) }, async (req) => {
    const p = parse(TargetParams, req.params);
    return db`SELECT p.user_id AS id, p.name, p.headline FROM follows f JOIN employee_profiles p ON p.user_id = f.follower_user_id
              JOIN users u ON u.id = p.user_id WHERE f.target_type = ${p.targetType} AND f.target_id = ${p.targetId} AND u.status = 'active' AND u.platform_role = 'user'
              ORDER BY f.created_at DESC LIMIT 200`;
  });
  app.get("/users/:targetId/following", { schema: doc({ tags: ["follow"], summary: "Who a person follows", auth: false }) }, async (req) => {
    const { targetId } = parse(z.object({ targetId: z.string().uuid() }), req.params);
    return db`
      SELECT f.target_type AS "type", f.target_id AS id, coalesce(p.name, c.name) AS name, p.headline
      FROM follows f LEFT JOIN employee_profiles p ON f.target_type = 'user' AND p.user_id = f.target_id
      LEFT JOIN companies c ON f.target_type = 'company' AND c.id = f.target_id
      WHERE f.follower_user_id = ${targetId}
        AND NOT EXISTS (SELECT 1 FROM users u WHERE f.target_type = 'user' AND u.id = f.target_id AND u.platform_role <> 'user')
      ORDER BY f.created_at DESC LIMIT 200`;
  });

  // FOL-02: block and mute. A block also removes follows in both directions.
  app.post("/blocks", { schema: doc({ tags: ["follow"], summary: "Block or mute a person or company", body: BlockSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(BlockSchema, req.body);
    if (b.targetType === "user" && b.targetId === u.id) throw badRequest("You cannot block yourself");
    await targetExists(b.targetType, b.targetId);
    await db.begin(async (tx) => {
      await tx`INSERT INTO blocks (blocker_user_id, blocked_type, blocked_id, kind) VALUES (${u.id}, ${b.targetType}, ${b.targetId}, ${b.kind}) ON CONFLICT DO NOTHING`;
      if (b.kind === "block") {
        await tx`DELETE FROM follows WHERE follower_user_id = ${u.id} AND target_type = ${b.targetType} AND target_id = ${b.targetId}`;
        if (b.targetType === "user") await tx`DELETE FROM follows WHERE follower_user_id = ${b.targetId} AND target_type = 'user' AND target_id = ${u.id}`;
      }
    });
    return { ok: true };
  });
  app.delete("/blocks/:kind/:targetType/:targetId", { schema: doc({ tags: ["follow"], summary: "Unblock or unmute" }) }, async (req) => {
    const u = requireUser(req);
    const p = parse(TargetParams.extend({ kind: z.enum(["block", "mute"]) }), req.params);
    await db`DELETE FROM blocks WHERE blocker_user_id = ${u.id} AND blocked_type = ${p.targetType} AND blocked_id = ${p.targetId} AND kind = ${p.kind}`;
    return { ok: true };
  });
  app.get("/me/blocks", { schema: doc({ tags: ["follow"], summary: "My blocked and muted accounts" }) }, async (req) => {
    const u = requireUser(req);
    return db`SELECT b.kind, b.blocked_type AS "type", b.blocked_id AS id, coalesce(p.name, c.name) AS name FROM blocks b
              LEFT JOIN employee_profiles p ON b.blocked_type = 'user' AND p.user_id = b.blocked_id
              LEFT JOIN companies c ON b.blocked_type = 'company' AND c.id = b.blocked_id WHERE b.blocker_user_id = ${u.id}`;
  });

  // SRCH-03: people and companies by name, role, skills and company. Blocked accounts are left out.
  // SS1 (26 Dec): with nothing typed or picked, people search never lists every member. It suggests current
  // colleagues and people the viewer follows; visitors who are not signed in get an empty list.
  // SS4 (27 Dec): the site's own "Cohort Admin" member account stays active but is never found here.
  app.get("/search", { schema: doc({ tags: ["search"], summary: "Search people and companies. People search with no filters returns only current colleagues and people you follow (suggested: true)", query: DirectorySearchSchema, auth: false }) }, async (req) => {
    const q = parse(DirectorySearchSchema, req.query);
    const offset = (q.page - 1) * q.pageSize;
    const viewer = req.user?.id ?? null;
    const like = "%" + q.q + "%";
    if (q.type === "companies") {
      const rows = await db`
        SELECT c.id, c.name, c.type, c.industry, c.size_band, c.verification_status, c.logo_url, count(*) OVER()::int AS total
        FROM companies c WHERE c.status = 'active' AND NOT c.is_platform ${q.q ? db`AND (c.name ILIKE ${like} OR c.domain ILIKE ${like})` : db``}
        ${viewer ? db`AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${viewer} AND b.blocked_type = 'company' AND b.blocked_id = c.id AND b.kind = 'block')` : db``}
        ORDER BY (c.verification_status = 'verified') DESC, similarity(c.name, ${q.q}) DESC, c.name LIMIT ${q.pageSize} OFFSET ${offset}`;
      return { total: rows[0]?.total ?? 0, page: q.page, items: rows.map((c) => ({ id: c.id, name: c.name, type: c.type, industry: c.industry, sizeBand: c.size_band, verified: c.verification_status === "verified", logoUrl: c.logo_url })) };
    }
    const suggested = !q.q && !q.roleId && !q.skillId && !q.companyId;
    if (suggested && !viewer) return { total: 0, page: q.page, suggested, items: [] };
    // Current workplaces of the person in `userId`: companies on Cohort by id, other employers by name.
    const workplaces = (userId: string | PendingQuery<Row[]>) => db`
      SELECT e.company_id, lower(btrim(c.name)) AS name FROM employment_entries e JOIN companies c ON c.id = e.company_id
        WHERE e.user_id = ${userId} AND e.is_current AND e.status <> 'rejected' AND e.exit_status NOT IN ('verified','not_verified')
      UNION ALL SELECT NULL, lower(btrim(o.company_name)) FROM outside_employment o WHERE o.user_id = ${userId} AND o.is_current`;
    const follows = viewer ? db`EXISTS (SELECT 1 FROM follows f WHERE f.follower_user_id = ${viewer} AND f.target_type = 'user' AND f.target_id = p.user_id)` : db`false`;
    const colleague = viewer ? db`EXISTS (SELECT 1 FROM (${workplaces(viewer)}) mine JOIN (${workplaces(db`p.user_id`)}) theirs
      ON CASE WHEN mine.company_id IS NOT NULL AND theirs.company_id IS NOT NULL THEN mine.company_id = theirs.company_id ELSE mine.name = theirs.name END)` : db`false`;
    const rows = await db`
      SELECT p.user_id AS id, p.name, p.headline, p.career_stage, coalesce(r.name, p.custom_role) AS role_name, l.name AS location_name, count(*) OVER()::int AS total,
        (SELECT c.name FROM employment_entries e JOIN companies c ON c.id = e.company_id WHERE e.user_id = p.user_id AND e.is_current
           AND e.status <> 'rejected' AND e.exit_status NOT IN ('verified','not_verified') ORDER BY (e.status = 'verified') DESC LIMIT 1) AS current_company
        ${suggested ? db`, ${colleague} AS colleague, ${follows} AS following` : db``}
      FROM employee_profiles p JOIN users u ON u.id = p.user_id
      LEFT JOIN roles r ON r.id = p.primary_role_id LEFT JOIN locations l ON l.id = p.location_id
      WHERE u.status = 'active' AND u.platform_role = 'user' AND lower(btrim(p.name)) <> ${`${config.platformName} admin`.toLowerCase()}
      ${suggested ? db`AND p.user_id <> ${viewer} AND (${colleague} OR ${follows})` : db``}
      ${q.q ? db`AND (p.name ILIKE ${like} OR p.headline ILIKE ${like} OR r.name ILIKE ${like} OR p.custom_role ILIKE ${like}
                 OR EXISTS (SELECT 1 FROM profile_skills ps JOIN skills s ON s.id = ps.skill_id WHERE ps.user_id = p.user_id AND s.name ILIKE ${like}))` : db``}
      ${q.roleId ? db`AND p.primary_role_id = ${q.roleId}` : db``}
      ${q.skillId ? db`AND EXISTS (SELECT 1 FROM profile_skills ps WHERE ps.user_id = p.user_id AND ps.skill_id = ${q.skillId})` : db``}
      ${q.companyId ? db`AND EXISTS (SELECT 1 FROM employment_entries e WHERE e.user_id = p.user_id AND e.company_id = ${q.companyId} AND e.status = 'verified')` : db``}
      ${viewer ? db`AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocked_type = 'user' AND b.kind = 'block'
                   AND ((b.blocker_user_id = ${viewer} AND b.blocked_id = p.user_id) OR (b.blocker_user_id = p.user_id AND b.blocked_id = ${viewer})))` : db``}
      ORDER BY ${suggested ? db`colleague DESC,` : db``} similarity(p.name, ${q.q}) DESC, p.name LIMIT ${q.pageSize} OFFSET ${offset}`;
    return {
      total: rows[0]?.total ?? 0, page: q.page, suggested,
      items: rows.map((p) => ({ id: p.id, name: p.name, headline: p.headline, isFresher: p.career_stage === "fresher", isStudent: p.career_stage === "student", role: p.role_name, location: p.location_name, currentCompany: p.current_company, ...(suggested ? { colleague: p.colleague, following: p.following } : {}) })),
    };
  });
}
