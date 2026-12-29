import type { FastifyInstance } from "fastify";
import { OAuth2Client } from "google-auth-library";
import {
  ChangePasswordSchema,
  ForgotPasswordSchema,
  GoogleLoginSchema,
  SocialCompleteSchema,
  LoginSchema,
  ResetPasswordSchema,
  SignupSchema,
  TokenSchema,
} from "@connect/shared";
import { config } from "../config.js";
import type { Db, Sql } from "../db/index.js";
import { createSession, requireUser, SESSION_COOKIE, setSessionCookie } from "../lib/auth.js";
import { hashPassword, newToken, sha256, verifyPassword } from "../lib/crypto.js";
import { badRequest, conflict, HttpError, notFound, unauthorized } from "../lib/errors.js";
import { acceptInvite } from "../lib/invite.js";
import { sendEmail } from "../lib/mailer.js";
import { storeImage } from "../lib/media.js";
import { doc, parse } from "../lib/validate.js";

const tags = ["auth"];
const authRate = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

async function sendVerifyEmail(db: Db, userId: string, email: string) {
  const token = newToken();
  await db`UPDATE one_time_codes SET used_at = now() WHERE user_id = ${userId} AND purpose = 'verify_email' AND used_at IS NULL`;
  await db`INSERT INTO one_time_codes (user_id, purpose, code_hash, email, expires_at)
           VALUES (${userId}, 'verify_email', ${sha256(token)}, ${email}, now() + interval '48 hours')`;
  await sendEmail(db, email, "Verify your email", `Confirm your email address to start using Cohort:\n${config.webOrigin}/verify-email?token=${token}\n\nThis link expires in 48 hours. If you did not sign up for Cohort, do not open it: someone else may have used your address.`);
}

/**
 * Links Google or LinkedIn to the account that already has this email; the provider has verified the email (29 Dec,
 * DECISIONS SF1). If the account never verified its email, whoever created it may be someone else, so every way in that
 * they had stops working: password, sessions, unused links and another provider's sign-in.
 */
async function linkByVerifiedEmail(db: Sql, userId: string, column: "google_sub" | "linkedin_sub", sub: string) {
  const removed = await db.begin(async (tx) => {
    const [u] = await tx<{ email: string; email_verified_at: Date | null; password_hash: string | null }[]>`
      SELECT email, email_verified_at, password_hash FROM users WHERE id = ${userId} FOR UPDATE`;
    if (u.email_verified_at) {
      await tx`UPDATE users SET ${tx(column)} = ${sub} WHERE id = ${userId} AND ${tx(column)} IS NULL`;
      return null;
    }
    await tx`UPDATE users SET password_hash = NULL, google_sub = NULL, linkedin_sub = NULL, failed_logins = 0, locked_until = NULL WHERE id = ${userId}`;
    await tx`UPDATE users SET ${tx(column)} = ${sub}, email_verified_at = now() WHERE id = ${userId}`;
    await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${userId} AND revoked_at IS NULL`;
    await tx`UPDATE one_time_codes SET used_at = now() WHERE user_id = ${userId} AND used_at IS NULL`;
    return u.password_hash ? u.email : null;
  });
  if (removed) {
    const name = column === "google_sub" ? "Google" : "LinkedIn";
    await sendEmail(db, removed, "Your Cohort password was removed", `You signed in to Cohort with ${name}. This email address had a Cohort account with a password, but the address was never confirmed, so we removed that password and signed out every other device.\n\nPlease check that the details on your profile are yours:\n${config.webOrigin}/me\n\nKeep signing in with ${name}, or set a new password with "Forgot password" on the login page:\n${config.webOrigin}/forgot-password`);
  }
}

async function recordConsents(db: Db, userId: string) {
  for (const kind of ["terms", "privacy", "age18"]) {
    await db`INSERT INTO consents (user_id, kind, version) VALUES (${userId}, ${kind}, ${config.termsVersion})`;
  }
}

// ---- Continue with Google / LinkedIn (21-22 Dec, Ritwick) ---------------------------------------
// Both sign-ins share name, email and profile photo only; work history is added on Cohort (DECISIONS CV1, SG1).
// Web flow: /auth/<provider>/start redirects to the provider, which sends the person back to /callback.
type Provider = "google" | "linkedin";
interface SocialUser { sub: string; name: string | null; email: string | null; emailVerified: boolean; picture: string | null }

const STATE_COOKIE = "social_state";
const redirectUri = (p: Provider) => `${config.webOrigin}/api/auth/${p}/callback`;
const safePath = (p: unknown) => (typeof p === "string" && /^\/(?!\/)[\w\-./?=&%]*$/.test(p) ? p : null);
const PROVIDERS: Record<Provider, {
  enabled: () => boolean;
  authorizeUrl: (state: string) => string;
  exchange: (code: string) => Promise<SocialUser | null>;
  column: "google_sub" | "linkedin_sub";
  pictureHost: RegExp;
}> = {
  google: {
    enabled: () => !!(config.googleClientId && config.googleClientSecret),
    authorizeUrl: (state) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: config.googleClientId, redirect_uri: redirectUri("google"), response_type: "code", scope: "openid email profile", state, prompt: "select_account" })}`,
    exchange: async (code) => {
      const tok = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri("google"), client_id: config.googleClientId, client_secret: config.googleClientSecret }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (!tok?.ok) return null;
      const { id_token } = (await tok.json()) as { id_token?: string };
      if (!id_token) return null;
      const ticket = await new OAuth2Client(config.googleClientId).verifyIdToken({ idToken: id_token, audience: config.googleClientId }).catch(() => null);
      const p = ticket?.getPayload();
      if (!p?.sub) return null;
      return { sub: p.sub, name: p.name ?? null, email: p.email?.toLowerCase() ?? null, emailVerified: !!p.email_verified, picture: p.picture ?? null };
    },
    column: "google_sub",
    pictureHost: /^https:\/\/[a-z0-9.-]*googleusercontent\.com\//i,
  },
  linkedin: {
    enabled: () => !!(config.linkedinClientId && config.linkedinClientSecret),
    authorizeUrl: (state) => `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({ response_type: "code", client_id: config.linkedinClientId, redirect_uri: redirectUri("linkedin"), state, scope: "openid profile email" })}`,
    exchange: async (code) => {
      const tok = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri("linkedin"), client_id: config.linkedinClientId, client_secret: config.linkedinClientSecret }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (!tok?.ok) return null;
      const { access_token } = (await tok.json()) as { access_token?: string };
      if (!access_token) return null;
      const me = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
      if (!me?.ok) return null;
      const u = (await me.json()) as { sub?: string; name?: string; given_name?: string; family_name?: string; email?: string; email_verified?: boolean; picture?: string };
      if (!u?.sub) return null;
      const name = (u.name ?? [u.given_name, u.family_name].filter(Boolean).join(" ")).trim() || null;
      return { sub: u.sub, name, email: u.email?.toLowerCase() ?? null, emailVerified: !!u.email_verified, picture: u.picture ?? null };
    },
    column: "linkedin_sub",
    pictureHost: /^https:\/\/[a-z0-9.-]*licdn\.com\//i,
  },
};
const isProvider = (p: unknown): p is Provider => p === "google" || p === "linkedin";

/** The provider's photo becomes the profile picture, re-encoded like any upload. Best effort: no photo is fine. */
async function importPicture(db: Db, userId: string, url: string | null, host: RegExp) {
  if (!url || !host.test(url)) return;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!r.ok) return;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) return;
    const img = await storeImage(db, buf, { purpose: "avatar", ownerId: userId, attached: true });
    await db`UPDATE employee_profiles SET avatar_url = ${img.url} WHERE user_id = ${userId} AND avatar_url IS NULL`;
  } catch {
    /* keep the account without a picture */
  }
}

export default async function authRoutes(app: FastifyInstance) {
  const db = app.db;

  app.get("/auth/providers", { schema: doc({ tags, summary: "Which outside sign-in options are switched on", auth: false }) }, async () => ({
    google: PROVIDERS.google.enabled(),
    linkedin: PROVIDERS.linkedin.enabled(),
  }));

  app.get("/auth/:provider/start", { schema: doc({ tags, summary: "Start Continue with Google or LinkedIn (redirects to the provider)", auth: false }), ...authRate }, async (req, reply) => {
    const provider = (req.params as any).provider;
    if (!isProvider(provider)) throw notFound("Sign-in option");
    if (!PROVIDERS[provider].enabled()) return reply.redirect(`${config.webOrigin}/login?social=off`);
    const state = newToken();
    const next = safePath((req.query as any)?.next);
    reply.setCookie(STATE_COOKIE, JSON.stringify({ state, next, provider }), { httpOnly: true, sameSite: "lax", secure: config.cookieSecure, path: "/", maxAge: 600 });
    return reply.redirect(PROVIDERS[provider].authorizeUrl(state));
  });

  app.get("/auth/:provider/callback", { schema: doc({ tags, summary: "Google or LinkedIn sends the person back here", auth: false }), ...authRate }, async (req, reply) => {
    const provider = (req.params as any).provider;
    if (!isProvider(provider)) throw notFound("Sign-in option");
    const P = PROVIDERS[provider];
    const q = req.query as { code?: string; state?: string; error?: string };
    const fail = (why: string) => reply.redirect(`${config.webOrigin}/login?social=${why}&via=${provider}`);
    let saved: { state?: string; next?: string | null; provider?: string } = {};
    try { saved = JSON.parse(req.cookies[STATE_COOKIE] ?? "{}"); } catch { /* treated as a bad state */ }
    reply.clearCookie(STATE_COOKIE, { path: "/" });
    if (q.error) return fail("cancelled");
    if (!q.code || !q.state || q.state !== saved.state || saved.provider !== provider) return fail("failed");
    const pu = await P.exchange(q.code);
    if (!pu) return fail("failed");
    const email = pu.email;
    // Link to an existing account by email only when the provider has verified that email.
    const col = db(P.column);
    const [u] = await db<{ id: string; status: string; sub: string | null }[]>`
      SELECT id, status, ${col} AS sub FROM users WHERE ${col} = ${pu.sub} ${email && pu.emailVerified ? db`OR email = ${email}` : db``}
      ORDER BY (${col} = ${pu.sub}) DESC NULLS LAST LIMIT 1`;
    if (u) {
      if (u.status !== "active") return fail("suspended");
      if (u.sub !== pu.sub) await linkByVerifiedEmail(db, u.id, P.column, pu.sub);
      const s = await createSession(db, u.id, req.headers["user-agent"]);
      setSessionCookie(reply, s.token, s.expires);
      return reply.redirect(`${config.webOrigin}${saved.next ?? "/"}`);
    }
    if (!email) return fail("no_email");
    const [taken] = await db`SELECT 1 FROM users WHERE email = ${email}`;
    if (taken) return fail("email_unverified"); // an account exists but the provider has not verified this email
    // New member: hold the provider's details while they choose their career stage, confirm 18+ and accept the terms.
    const token = newToken();
    const name = (pu.name ?? email.split("@")[0]).slice(0, 100);
    await db`INSERT INTO pending_social_signups (token_hash, provider, subject, email, email_verified, name, picture_url, expires_at)
             VALUES (${sha256(token)}, ${provider}, ${pu.sub}, ${email}, ${pu.emailVerified}, ${name}, ${pu.picture}, now() + interval '30 minutes')`;
    const next = saved.next ? `&next=${encodeURIComponent(saved.next)}` : "";
    return reply.redirect(`${config.webOrigin}/signup?social=${token}${next}`);
  });

  app.get("/auth/social/pending/:token", { schema: doc({ tags, summary: "Name, email and photo Google or LinkedIn gave for a sign-up in progress", auth: false }), ...authRate }, async (req) => {
    const token = String((req.params as any).token ?? "");
    const [p] = await db`SELECT provider, name, email, picture_url FROM pending_social_signups WHERE token_hash = ${sha256(token)} AND used_at IS NULL AND expires_at > now()`;
    if (!p) throw badRequest("This sign-in has expired. Please try again.");
    return { provider: p.provider, name: p.name, email: p.email, pictureUrl: p.picture_url };
  });

  app.post("/auth/social/complete", { schema: doc({ tags, summary: "Finish signing up with Google or LinkedIn", body: SocialCompleteSchema, auth: false }), ...authRate }, async (req, reply) => {
    const b = parse(SocialCompleteSchema, req.body);
    const [p] = await db`SELECT * FROM pending_social_signups WHERE token_hash = ${sha256(b.token)} AND used_at IS NULL AND expires_at > now()`;
    if (!p || !isProvider(p.provider)) throw badRequest("This sign-in has expired. Please try again.");
    const P = PROVIDERS[p.provider as Provider];
    const col = db(P.column);
    const [exists] = await db`SELECT 1 FROM users WHERE email = ${p.email} OR ${col} = ${p.subject}`;
    if (exists) throw conflict("An account with this email already exists. Log in instead.");
    const userId = await db.begin(async (tx) => {
      await tx`UPDATE pending_social_signups SET used_at = now() WHERE id = ${p.id}`;
      const [n] = await tx<{ id: string }[]>`
        INSERT INTO users (email, ${col}, email_verified_at, terms_accepted_at, age_confirmed_at, adult_confirmed_at)
        VALUES (${p.email}, ${p.subject}, ${p.email_verified ? new Date() : null}, now(), now(), now()) RETURNING id`;
      await tx`INSERT INTO employee_profiles (user_id, name, career_stage) VALUES (${n.id}, ${p.name}, ${b.careerStage})`;
      await recordConsents(tx, n.id);
      if (!p.email_verified) await sendVerifyEmail(tx, n.id, p.email);
      await acceptInvite(tx, n.id, b.inviteCode);
      return n.id;
    });
    await importPicture(db, userId, p.picture_url, P.pictureHost);
    const s = await createSession(db, userId, req.headers["user-agent"]);
    setSessionCookie(reply, s.token, s.expires);
    reply.code(201);
    return { userId, token: s.token };
  });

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
    let [u] = await db<{ id: string; status: string; google_sub: string | null }[]>`SELECT id, status, google_sub FROM users WHERE google_sub = ${p.sub} OR email = ${email} ORDER BY (google_sub = ${p.sub}) DESC NULLS LAST LIMIT 1`;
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
    }
    if (u.status !== "active") throw new HttpError(403, "suspended", "This account is not active");
    if (u.google_sub !== p.sub) await linkByVerifiedEmail(db, u.id, "google_sub", p.sub);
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
      // A reset link proves control of the mailbox, so it also verifies the email. If the email was not verified before,
      // a Google or LinkedIn sign-in on the account may be someone else's, so it is removed (SF1).
      await tx`UPDATE users SET google_sub = NULL, linkedin_sub = NULL WHERE id = ${c.user_id} AND email_verified_at IS NULL`;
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
