import { randomBytes } from "node:crypto";
import type { Db } from "../db/index.js";
import { notify } from "./notify.js";

/** Short, unguessable code for a personal invite link: 10 URL-safe characters. */
export const newInviteCode = () => randomBytes(8).toString("base64url").slice(0, 10);

/** The member's live invite link, made on first use. */
export async function liveInviteCode(db: Db, userId: string): Promise<string> {
  const [cur] = await db<{ code: string }[]>`SELECT code FROM invite_links WHERE user_id = ${userId} AND revoked_at IS NULL`;
  if (cur) return cur.code;
  const [row] = await db<{ code: string }[]>`
    INSERT INTO invite_links (code, user_id) VALUES (${newInviteCode()}, ${userId})
    ON CONFLICT (user_id) WHERE revoked_at IS NULL DO NOTHING RETURNING code`;
  if (row) return row.code;
  const [again] = await db<{ code: string }[]>`SELECT code FROM invite_links WHERE user_id = ${userId} AND revoked_at IS NULL`;
  return again.code;
}

/** The inviter behind a live code, if the code is live and the inviter is an active person member. */
export async function inviterFor(db: Db, code: string) {
  const [r] = await db<{ id: string; name: string; headline: string | null; avatar_url: string | null }[]>`
    SELECT u.id, p.name, p.headline, p.avatar_url FROM invite_links l JOIN users u ON u.id = l.user_id JOIN employee_profiles p ON p.user_id = u.id
    WHERE l.code = ${code} AND l.revoked_at IS NULL AND u.status = 'active' AND u.platform_role = 'user'`;
  return r ?? null;
}

/**
 * After a sign-up through an invite link: record who invited the new member, have the new member follow the inviter,
 * and tell the inviter (with the "A friend joined!" celebration) so they can follow back. A dead code is ignored.
 */
export async function acceptInvite(db: Db, newUserId: string, code: string | undefined) {
  if (!code) return;
  const inviter = await inviterFor(db, code);
  if (!inviter || inviter.id === newUserId) return;
  await db`UPDATE users SET invited_by = ${inviter.id}, invite_code = ${code} WHERE id = ${newUserId} AND invited_by IS NULL`;
  await db`INSERT INTO follows (follower_user_id, target_type, target_id) VALUES (${newUserId}, 'user', ${inviter.id}) ON CONFLICT DO NOTHING`;
  const [me] = await db<{ name: string }[]>`SELECT name FROM employee_profiles WHERE user_id = ${newUserId}`;
  await notify(db, [inviter.id], "invite_joined", {
    text: `${me.name} joined Connect from your invite and now follows you. Follow them back?`,
    link: `/people/${newUserId}`,
    celebrate: "friend_joined",
  });
}
