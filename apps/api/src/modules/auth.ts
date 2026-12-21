import type { FastifyInstance } from "fastify";
import { OAuth2Client } from "google-auth-library";
import {
  ChangePasswordSchema,
  ForgotPasswordSchema,
  GoogleLoginSchema,
  LoginSchema,
  ResetPasswordSchema,
  SignupSchema,
  TokenSchema,
} from "@connect/shared";
import { config } from "../config.js";
import type { Db } from "../db/index.js";
import { createSession, requireUser, SESSION_COOKIE, setSessionCookie } from "../lib/auth.js";
import { hashPassword, newToken, sha256, verifyPassword } from "../lib/crypto.js";
import { badRequest, conflict, HttpError, unauthorized } from "../lib/errors.js";
import { acceptInvite } from "../lib/invite.js";
import { sendEmail } from "../lib/mailer.js";
import { doc, parse } from "../lib/validate.js";

const tags = ["auth"];
const authRate = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

async function sendVerifyEmail(db: Db, userId: string, email: string) {
  const token = newToken();
  await db`UPDATE one_time_codes SET used_at = now() WHERE user_id = ${userId} AND purpose = 'verify_email' AND used_at IS NULL`;
  await db`INSERT INTO one_time_codes (user_id, purpose, code_hash, email, expires_at)
           VALUES (${userId}, 'verify_email', ${sha256(token)}, ${email}, now() + interval '48 hours')`;
  await sendEmail(db, email, "Verify your email", `Confirm your email address to start using Cohort:\n${config.webOrigin}/verify-email?token=${token}\n\nThis link expires in 48 hours.`);
}

async function recordConsents(db: Db, userId: string) {
  for (const kind of ["terms", "privacy", "age18"]) {
    await db`INSERT INTO consents (user_id, kind, version) VALUES (${userId}, ${kind}, ${config.termsVersion})`;
  }
}

export default async function authRoutes(app: FastifyInstance) {
  const db = app.db;

  app.post("/auth/signup", { schema: doc({ tags, summary: "Sign up with email and password (ACC-01, ACC-02)", body: SignupSchema, auth: false }), ...authRate }, async (req, reply) => {
    const b = parse(SignupSchema, req.body);
    const [exists] = await db`SELECT 1 FROM users WHERE email = ${b.email}`;
    if (exists) throw conflict("An account with this email already exists");
    const pw = await hashPassword(b.password);
    const userId = await db.begin(async (tx) => {
      const [u] = await tx<{ id: string }[]>`
        INSERT INTO users (email, password_hash, terms_accepted_at, age_confirmed_at, adult_confirmed_at) VALUES (${b.email}, ${pw}, now(), now(), now()) RETURNING id`;
      await tx`INSERT INTO employee_profiles (user_id, name, career_stage) VALUES (${u.id}, ${b.name}, ${b.careerStage})`;
      await recordConsents(tx, u.id);
      await sendVerifyEmail(tx, u.id, b.email);
      await acceptInvite(tx, u.id, b.inviteCode);
      return u.id;
    });
    const s = await createSession(db, userId, req.headers["user-agent"]);
    setSessionCookie(reply, s.token, s.expires);
    reply.code(201);
    return { userId, token: s.token };
  });

  app.post("/auth/login", { schema: doc({ tags, summary: "Log in (ACC-03), with lockout after repeated failures", body: LoginSchema, auth: false }), ...authRate }, async (req, reply) => {
    const b = parse(LoginSchema, req.body);
    const [u] = await db<{ id: string; password_hash: string | null; status: string; failed_logins: number; locked_until: Date | null }[]>`
      SELECT id, password_hash, status, failed_logins, locked_until FROM users WHERE email = ${b.email}`;
    if (u?.locked_until && u.locked_until > new Date()) throw new HttpError(429, "locked", "Too many failed attempts. Try again later or reset your password.");
    const ok = u?.password_hash ? await verifyPassword(u.password_hash, b.password) : false;
    if (!u || !ok) {
      if (u) {
        const fails = u.failed_logins + 1;
        const lock = fails >= config.lockout.maxFailures ? new Date(Date.now() + config.lockout.minutes * 60e3) : null;
        await db`UPDATE users SET failed_logins = ${lock ? 0 : fails}, locked_until = ${lock} WHERE id = ${u.id}`;
      }
      throw unauthorized("Email or password is incorrect");
    }
    if (u.status !== "active") throw new HttpError(403, "suspended", "This account is not active");
    await db`UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ${u.id}`;
    const s = await createSession(db, u.id, req.headers["user-agent"]);
    setSessionCookie(reply, s.token, s.expires);
    return { userId: u.id, token: s.token };
  });

  app.post("/auth/google", { schema: doc({ tags, summary: "Sign in or sign up with a Google ID token", body: GoogleLoginSchema, auth: false }), ...authRate }, async (req, reply) => {
    const b = parse(GoogleLoginSchema, req.body);
    if (!config.googleClientId) throw badRequest("Google sign-in is not configured");
    const client = new OAuth2Client(config.googleClientId);
    const ticket = await client.verifyIdToken({ idToken: b.idToken, audience: config.googleClientId }).catch(() => null);
    const p = ticket?.getPayload();
    if (!p?.sub || !p.email || !p.email_verified) throw unauthorized("Google sign-in failed");
    const email = p.email.toLowerCase();
    let [u] = await db<{ id: string; status: string; google_sub: string | null }[]>`SELECT id, status, google_sub FROM users WHERE google_sub = ${p.sub} OR email = ${email} ORDER BY (google_sub = ${p.sub}) DESC LIMIT 1`;
    if (!u) {
      // New account: the client must collect career stage, age and terms first (ACC-01/02).
      if (!b.careerStage || b.confirmAge18 !== true || b.acceptTerms !== true)
        throw new HttpError(428, "signup_details_required", "Choose Working professional, Fresher or Student, confirm you are 18 or over, and accept the terms");
      u = await db.begin(async (tx) => {
        const [n] = await tx<{ id: string; status: string; google_sub: string }[]>`
          INSERT INTO users (email, google_sub, email_verified_at, terms_accepted_at, age_confirmed_at, adult_confirmed_at)
          VALUES (${email}, ${p.sub}, now(), now(), now(), now()) RETURNING id, status, google_sub`;
        await tx`INSERT INTO employee_profiles (user_id, name, career_stage) VALUES (${n.id}, ${p.name ?? email.split("@")[0]}, ${b.careerStage!})`;
        await recordConsents(tx, n.id);
        await acceptInvite(tx, n.id, b.inviteCode);
        return n;
      });
    } else if (!u.google_sub) {
      await db`UPDATE users SET google_sub = ${p.sub}, email_verified_at = coalesce(email_verified_at, now()) WHERE id = ${u.id}`;
    }
    if (u.status !== "active") throw new HttpError(403, "suspended", "This account is not active");
    const s = await createSession(db, u.id, req.headers["user-agent"]);
    setSessionCookie(reply, s.token, s.expires);
    return { userId: u.id, token: s.token };
  });

  app.post("/auth/logout", { schema: doc({ tags, summary: "Log out this session" }) }, async (req, reply) => {
    if (req.user) await db`UPDATE sessions SET revoked_at = now() WHERE id = ${req.user.sessionId}`;
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/auth/sessions", { schema: doc({ tags, summary: "List active sessions (ACC-03)" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`SELECT id, user_agent, created_at, last_seen_at FROM sessions WHERE user_id = ${u.id} AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC`;
    return rows.map((r) => ({ id: r.id, userAgent: r.user_agent, createdAt: r.created_at, lastSeenAt: r.last_seen_at, current: r.id === u.sessionId }));
  });

  app.post("/auth/sessions/revoke-others", { schema: doc({ tags, summary: "Sign out all other sessions" }) }, async (req) => {
    const u = requireUser(req);
    await db`UPDATE sessions SET revoked_at = now() WHERE user_id = ${u.id} AND id <> ${u.sessionId} AND revoked_at IS NULL`;
    return { ok: true };
  });

  app.post("/auth/verify-email", { schema: doc({ tags, summary: "Confirm email with the link token", body: TokenSchema, auth: false }), ...authRate }, async (req) => {
    const b = parse(TokenSchema, req.body);
    const [c] = await db<{ id: string; user_id: string }[]>`
      SELECT id, user_id FROM one_time_codes WHERE purpose = 'verify_email' AND code_hash = ${sha256(b.token)} AND used_at IS NULL AND expires_at > now()`;
    if (!c) throw badRequest("This link is invalid or has expired");
    await db`UPDATE one_time_codes SET used_at = now() WHERE id = ${c.id}`;
    await db`UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = ${c.user_id}`;
    return { ok: true };
  });

  app.post("/auth/resend-verification", { schema: doc({ tags, summary: "Send a new verification email" }), ...authRate }, async (req) => {
    const u = requireUser(req);
    if (!u.emailVerified) await sendVerifyEmail(db, u.id, u.email);
    return { ok: true };
  });

  app.post("/auth/forgot-password", { schema: doc({ tags, summary: "Request a password reset email", body: ForgotPasswordSchema, auth: false }), ...authRate }, async (req) => {
    const b = parse(ForgotPasswordSchema, req.body);
    const [u] = await db<{ id: string }[]>`SELECT id FROM users WHERE email = ${b.email} AND status = 'active'`;
    if (u) {
      const token = newToken();
      await db`INSERT INTO one_time_codes (user_id, purpose, code_hash, expires_at) VALUES (${u.id}, 'reset_password', ${sha256(token)}, now() + interval '1 hour')`;
      await sendEmail(db, b.email, "Reset your password", `Reset your password here:\n${config.webOrigin}/reset-password?token=${token}\n\nThis link expires in 1 hour. If you did not ask for this, ignore this email.`);
    }
    return { ok: true }; // same answer either way, to avoid revealing accounts
  });

  app.post("/auth/reset-password", { schema: doc({ tags, summary: "Set a new password with a reset token", body: ResetPasswordSchema, auth: false }), ...authRate }, async (req) => {
    const b = parse(ResetPasswordSchema, req.body);
    const [c] = await db<{ id: string; user_id: string }[]>`
      SELECT id, user_id FROM one_time_codes WHERE purpose = 'reset_password' AND code_hash = ${sha256(b.token)} AND used_at IS NULL AND expires_at > now()`;
    if (!c) throw badRequest("This link is invalid or has expired");
    const pw = await hashPassword(b.password);
    await db.begin(async (tx) => {
      await tx`UPDATE one_time_codes SET used_at = now() WHERE id = ${c.id}`;
      // A reset link proves control of the mailbox, so it also verifies the email.
      await tx`UPDATE users SET password_hash = ${pw}, failed_logins = 0, locked_until = NULL, email_verified_at = coalesce(email_verified_at, now()) WHERE id = ${c.user_id}`;
      await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${c.user_id} AND revoked_at IS NULL`;
    });
    return { ok: true };
  });

  app.post("/auth/change-password", { schema: doc({ tags, summary: "Change password", body: ChangePasswordSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(ChangePasswordSchema, req.body);
    const [row] = await db<{ password_hash: string | null }[]>`SELECT password_hash FROM users WHERE id = ${u.id}`;
    if (!row?.password_hash || !(await verifyPassword(row.password_hash, b.currentPassword))) throw badRequest("Current password is incorrect");
    await db`UPDATE users SET password_hash = ${await hashPassword(b.newPassword)} WHERE id = ${u.id}`;
    await db`UPDATE sessions SET revoked_at = now() WHERE user_id = ${u.id} AND id <> ${u.sessionId} AND revoked_at IS NULL`;
    return { ok: true };
  });
}
