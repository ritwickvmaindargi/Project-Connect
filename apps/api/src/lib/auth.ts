import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config.js";
import type { Db } from "../db/index.js";
import { newToken, sha256 } from "./crypto.js";
import { forbidden, HttpError, unauthorized } from "./errors.js";

export interface AuthUser {
  id: string;
  email: string;
  platformRole: "user" | "moderator" | "admin";
  emailVerified: boolean;
  /** Confirmed "I am 18 or over". Set at sign-up since 21 Dec (18+ only); older accounts that joined at 16 confirm it once before job actions. */
  adultConfirmed: boolean;
  sessionId: string;
}

declare module "fastify" {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export const SESSION_COOKIE = "sid";

export async function createSession(db: Db, userId: string, userAgent?: string) {
  const token = newToken();
  const expires = new Date(Date.now() + config.sessionDays * 864e5);
  await db`INSERT INTO sessions (user_id, token_hash, user_agent, expires_at) VALUES (${userId}, ${sha256(token)}, ${userAgent?.slice(0, 300) ?? null}, ${expires})`;
  return { token, expires };
}

export function setSessionCookie(reply: FastifyReply, token: string, expires: Date) {
  reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: config.cookieSecure, path: "/", expires });
}

/** Resolves the session from the `sid` cookie (web) or an `Authorization: Bearer` header (mobile). */
export async function resolveUser(db: Db, req: FastifyRequest): Promise<{ user: AuthUser | null; viaCookie: boolean }> {
  const header = req.headers.authorization;
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : null;
  const token = bearer ?? req.cookies?.[SESSION_COOKIE] ?? null;
  if (!token) return { user: null, viaCookie: false };
  const [row] = await db<{ sid: string; id: string; email: string; platform_role: AuthUser["platformRole"]; email_verified_at: Date | null; adult_confirmed_at: Date | null; status: string; last_seen_at: Date }[]>`
    SELECT s.id AS sid, s.last_seen_at, u.id, u.email, u.platform_role, u.email_verified_at, u.adult_confirmed_at, u.status
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sha256(token)} AND s.revoked_at IS NULL AND s.expires_at > now()`;
  if (!row || row.status !== "active") return { user: null, viaCookie: false };
  if (Date.now() - row.last_seen_at.getTime() > 3600e3) {
    await db`UPDATE sessions SET last_seen_at = now(), expires_at = now() + ${config.sessionDays + " days"}::interval WHERE id = ${row.sid}`;
  }
  return {
    user: { id: row.id, email: row.email, platformRole: row.platform_role, emailVerified: !!row.email_verified_at, adultConfirmed: !!row.adult_confirmed_at, sessionId: row.sid },
    viaCookie: !bearer,
  };
}

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
/** ACC-01: verified email is needed before following, applying, creating companies, etc. */
export function requireVerified(req: FastifyRequest): AuthUser {
  const u = requireUser(req);
  if (!u.emailVerified) throw forbidden("Please verify your email address first");
  return u;
}
/** Ritwick, 21 Dec: Cohort is 18+ only. Accounts from when sign-up was 16+ must confirm 18 once before job actions. */
export function requireAdult(u: AuthUser): AuthUser {
  if (!u.adultConfirmed) throw new HttpError(403, "age_18_required", "You must be 18 or over to apply for jobs. Confirm your age to continue.");
  return u;
}
export function requirePlatform(req: FastifyRequest, role: "moderator" | "admin"): AuthUser {
  const u = requireUser(req);
  const ok = role === "moderator" ? u.platformRole !== "user" : u.platformRole === "admin";
  if (!ok) throw forbidden();
  return u;
}

/** Platform staff (admins and moderators) use dedicated console accounts: no profile, posts, follows or applications. */
export const isStaff = (u: Pick<AuthUser, "platformRole"> | null | undefined) => !!u && u.platformRole !== "user";

// What a staff account may still do outside /admin: sign in and out, manage its password and sessions, and read notifications.
const STAFF_WRITE_PREFIXES = ["/admin/", "/auth/", "/notifications"];
const STAFF_WRITE_ROUTES = new Set(["PUT /me/notification-prefs", "POST /job-alerts/unsubscribe"]);
// Personal pages that only make sense for members (feed, applications, suggestions, saved jobs, posting quota and so on).
const STAFF_BLOCKED_READS = ["/feed/", "/me/applications", "/me/suggestions", "/me/saved-jobs", "/me/job-alerts", "/me/post-quota", "/me/taggable", "/me/work-emails", "/me/export", "/me/topic-mutes", "/me/blocks", "/messages", "/me/recommendation", "/me/referrals", "/me/invites", "/me/invite-link", "/me/profile-views", "/me/google-listing"];

/** Returns true when a staff account may call this route (method + route pattern, e.g. "POST /posts"). */
export function staffMayCall(method: string, route: string): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return !STAFF_BLOCKED_READS.some((p) => route.startsWith(p));
  return STAFF_WRITE_PREFIXES.some((p) => route.startsWith(p)) || STAFF_WRITE_ROUTES.has(`${method} ${route}`);
}
