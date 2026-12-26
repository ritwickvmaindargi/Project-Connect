import type { FastifyInstance } from "fastify";
import { LIMITS } from "@connect/shared";
import { requireUser } from "../lib/auth.js";
import { notFound } from "../lib/errors.js";
import { doc, params } from "../lib/validate.js";

const tags = ["profile"];
const LIST_MAX = 100;

/** Who viewed your profile (26 Dec, DECISIONS PV1-PV8). */
export default async function profileViewRoutes(app: FastifyInstance) {
  const db = app.db;

  // The page calls this when a profile is opened; reading a profile through the API never records a visit by itself.
  app.post("/users/:id/view", { schema: doc({ tags, summary: "Record that I opened this profile, so its owner sees my name" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const [target] = await db`SELECT 1 FROM users WHERE id = ${id} AND status = 'active' AND platform_role = 'user'`;
    if (!target) throw notFound("Profile");
    if (id !== u.id) {
      // PV2: nothing is recorded before the member was told. The 10 seconds leave out the page where the notice first appears.
      await db`
        INSERT INTO profile_views (viewed_user_id, viewer_user_id)
        SELECT ${id}::uuid, me.id FROM users me WHERE me.id = ${u.id} AND me.profile_views_told_at < now() - interval '10 seconds'
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocked_type = 'user' AND b.kind = 'block'
            AND ((b.blocker_user_id = ${id} AND b.blocked_id = ${u.id}) OR (b.blocker_user_id = ${u.id} AND b.blocked_id = ${id})))
        ON CONFLICT (viewed_user_id, viewer_user_id) DO UPDATE SET viewed_at = now()`;
    }
    return { ok: true };
  });

  app.get("/me/profile-views", { schema: doc({ tags, summary: "Who viewed my profile, latest first" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`
      SELECT p.user_id AS id, p.name, p.headline, p.avatar_url, coalesce(r.name, p.custom_role) AS role, v.viewed_at, count(*) OVER()::int AS total
      FROM profile_views v JOIN users vu ON vu.id = v.viewer_user_id JOIN employee_profiles p ON p.user_id = v.viewer_user_id
      LEFT JOIN roles r ON r.id = p.primary_role_id
      WHERE v.viewed_user_id = ${u.id} AND v.viewed_at > now() - ${LIMITS.profileViewDays + " days"}::interval
        AND vu.status = 'active' AND vu.platform_role = 'user'
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocked_type = 'user' AND b.kind = 'block'
          AND ((b.blocker_user_id = ${u.id} AND b.blocked_id = vu.id) OR (b.blocker_user_id = vu.id AND b.blocked_id = ${u.id})))
      ORDER BY v.viewed_at DESC LIMIT ${LIST_MAX}`;
    return {
      days: LIMITS.profileViewDays,
      total: (rows[0]?.total as number) ?? 0,
      viewers: rows.map((v) => ({ id: v.id, name: v.name, headline: v.headline, avatarUrl: v.avatar_url, role: v.role, viewedAt: v.viewed_at })),
    };
  });

  app.post("/me/profile-views/notice-shown", { schema: doc({ tags, summary: "I have seen the notice that members can see who viewed their profile" }) }, async (req) => {
    const u = requireUser(req);
    await db`UPDATE users SET profile_views_told_at = now() WHERE id = ${u.id} AND profile_views_told_at IS NULL`;
    return { ok: true };
  });
}
