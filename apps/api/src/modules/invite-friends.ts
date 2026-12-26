import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { InviteCode } from "@connect/shared";
import { config } from "../config.js";
import { requireUser } from "../lib/auth.js";
import { forbidden, notFound } from "../lib/errors.js";
import { inviterFor, liveInviteCode, newInviteCode } from "../lib/invite.js";
import { doc, parse } from "../lib/validate.js";

const tags = ["invite-friends"];

/** Invite a friend (21 Dec 2026): one personal link per person member, shared by the member themselves. */
export default async function inviteFriendRoutes(app: FastifyInstance) {
  const db = app.db;

  async function summary(userId: string) {
    const code = await liveInviteCode(db, userId);
    const people = await db`
      SELECT u.id, p.name, p.headline, p.avatar_url AS "avatarUrl", u.created_at AS "joinedAt",
        EXISTS (SELECT 1 FROM follows f WHERE f.follower_user_id = ${userId} AND f.target_type = 'user' AND f.target_id = u.id) AS "followingBack"
      FROM users u JOIN employee_profiles p ON p.user_id = u.id
      WHERE u.invited_by = ${userId} AND u.status = 'active' AND u.platform_role = 'user' ORDER BY u.created_at DESC LIMIT 200`;
    const [{ n }] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM users WHERE invited_by = ${userId} AND status <> 'deleted' AND platform_role = 'user'`;
    return { code, url: `${config.webOrigin}/signup?invite=${code}`, joined: n, people };
  }

  app.get("/me/invite-link", { schema: doc({ tags, summary: "My personal invite link and the people who joined from it" }) }, async (req) => {
    const u = requireUser(req);
    if (u.platformRole !== "user") throw forbidden("Admin accounts cannot invite members");
    return summary(u.id);
  });

  app.post("/me/invite-link/reset", { schema: doc({ tags, summary: "Turn off my current invite link and make a new one" }), config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (req) => {
    const u = requireUser(req);
    if (u.platformRole !== "user") throw forbidden("Admin accounts cannot invite members");
    await db.begin(async (tx) => {
      await tx`UPDATE invite_links SET revoked_at = now() WHERE user_id = ${u.id} AND revoked_at IS NULL`;
      await tx`INSERT INTO invite_links (code, user_id) VALUES (${newInviteCode()}, ${u.id})`;
    });
    return summary(u.id);
  });

  // Public: the sign-up page shows "Invited by ..." from this.
  app.get("/invite-links/:code", { schema: doc({ tags, summary: "Who a live invite link belongs to (for the sign-up page)", auth: false }) }, async (req) => {
    const { code } = parse(z.object({ code: InviteCode }), req.params);
    const r = await inviterFor(db, code);
    if (!r) throw notFound("Invite link");
    return { inviter: { id: r.id, name: r.name, headline: r.headline, avatarUrl: r.avatar_url } };
  });
}
