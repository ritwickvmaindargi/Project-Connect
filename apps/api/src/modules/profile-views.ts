import type { FastifyInstance } from "fastify";
import { LIMITS, ProfileVisitsSchema } from "@connect/shared";
import { requireUser } from "../lib/auth.js";
import { notFound } from "../lib/errors.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["profile"];
const LIST_MAX = 100;

/** Who viewed your profile (26 Dec, DECISIONS PV1-PV8). */
export default async function profileViewRoutes(app: FastifyInstance) {
  const db = app.db;

  const showsVisits = async (userId: string) =>
    (await db<{ show: boolean | null }[]>`SELECT show_profile_visits AS show FROM users WHERE id = ${userId}`)[0].show;

  // The page calls this when a profile is opened; reading a profile through the API never records a visit by itself.
  app.post("/users/:id/view", { schema: doc({ tags, summary: "Record that I opened this profile. Recorded only if I chose to show my visits; showMyVisits is null until I choose." }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const [target] = await db`SELECT 1 FROM users WHERE id = ${id} AND status = 'active' AND platform_role = 'user'`;
    if (!target) throw notFound("Profile");
    if (id !== u.id) {
      // The choice is read and locked in the same statement, so a visit cannot slip in while someone is hiding theirs.
      await db`
        INSERT INTO profile_views (viewed_user_id, viewer_user_id)
        SELECT ${id}::uuid, me.id FROM users me WHERE me.id = ${u.id} AND me.show_profile_visits
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocked_type = 'user' AND b.kind = 'block'
            AND ((b.blocker_user_id = ${id} AND b.blocked_id = ${u.id}) OR (b.blocker_user_id = ${u.id} AND b.blocked_id = ${id})))
        FOR SHARE OF me
        ON CONFLICT (viewed_user_id, viewer_user_id) DO UPDATE SET viewed_at = now()`;
    }
    return { showMyVisits: await showsVisits(u.id) };
  });

  app.get("/me/profile-views", { schema: doc({ tags, summary: "Who viewed my profile: the number, and names if I show my own visits" }) }, async (req) => {
    const u = requireUser(req);
    const showMyVisits = await showsVisits(u.id);
    const rows = await db`
      SELECT p.user_id AS id, p.name, p.headline, p.avatar_url, coalesce(r.name, p.custom_role) AS role, v.viewed_at, count(*) OVER()::int AS total
      FROM profile_views v JOIN users vu ON vu.id = v.viewer_user_id JOIN employee_profiles p ON p.user_id = v.viewer_user_id
      LEFT JOIN roles r ON r.id = p.primary_role_id
      WHERE v.viewed_user_id = ${u.id} AND v.viewed_at > now() - ${LIMITS.profileViewDays + " days"}::interval
        AND vu.status = 'active' AND vu.platform_role = 'user' AND vu.show_profile_visits
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocked_type = 'user' AND b.kind = 'block'
          AND ((b.blocker_user_id = ${u.id} AND b.blocked_id = vu.id) OR (b.blocker_user_id = vu.id AND b.blocked_id = ${u.id})))
      ORDER BY v.viewed_at DESC LIMIT ${LIST_MAX}`;
    return {
      showMyVisits,
      days: LIMITS.profileViewDays,
      total: (rows[0]?.total as number) ?? 0,
      // PV4: names are an exchange. Someone who keeps their own visits private sees only the number.
      viewers: showMyVisits ? rows.map((v) => ({ id: v.id, name: v.name, headline: v.headline, avatarUrl: v.avatar_url, role: v.role, viewedAt: v.viewed_at })) : [],
    };
  });

  app.put("/me/profile-views", { schema: doc({ tags, summary: "Show or hide my visits to other profiles. Hiding also deletes my past visits.", body: ProfileVisitsSchema }) }, async (req) => {
    const u = requireUser(req);
    const { showMyVisits } = parse(ProfileVisitsSchema, req.body);
    await db.begin(async (tx) => {
      await tx`UPDATE users SET show_profile_visits = ${showMyVisits} WHERE id = ${u.id}`;
      if (!showMyVisits) await tx`DELETE FROM profile_views WHERE viewer_user_id = ${u.id}`;
    });
    return { ok: true };
  });
}
