import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config } from "../src/config.js";
import { sha256 } from "../src/lib/crypto.js";
import { lastEmail, setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const job = (over: Record<string, unknown> = {}) => ({ companyName: "Globex Analytics", title: "Data Analyst", employmentType: "full_time", startDate: "2019-02-01", endDate: "2022-01-01", isCurrent: false, ...over });

describe("work history at companies not on Cohort (Ritwick, 21 Dec)", () => {
  it("anyone can add one by hand; it is Pending verification and can be edited or deleted", async () => {
    const me = await signup(ctx.app, ctx.sql);
    const add = await me.req("POST", "/me/outside-employment", job());
    expect(add.status).toBe(201);
    expect((await me.req("POST", "/me/outside-employment", job({ endDate: "2018-01-01" }))).status).toBe(400);
    expect((await me.req("PUT", `/me/outside-employment/${add.body.id}`, job({ title: "Senior Data Analyst" }))).status).toBe(200);
    const pub = JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${me.id}` })).body);
    expect(pub.outsideExperience[0]).toMatchObject({ title: "Senior Data Analyst", status: "pending_verification" });
    const other = await signup(ctx.app, ctx.sql);
    expect((await other.req("DELETE", `/me/outside-employment/${add.body.id}`)).status).toBe(404);
    expect((await me.req("DELETE", `/me/outside-employment/${add.body.id}`)).status).toBe(200);
  });

  it("when the company joins, the job moves to it and waits for the company's approval", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "globex.test"); // company name GLOBEX
    const me = await signup(ctx.app, ctx.sql);
    const add = await me.req("POST", "/me/outside-employment", job({ companyName: "Globex", isCurrent: true, endDate: null }));
    const self = (await me.req("GET", "/me")).body;
    expect(self.profile.outsideExperience[0].companyOnCohort).toMatchObject({ id: companyId });
    const mv = await me.req("POST", `/me/outside-employment/${add.body.id}/move`, { companyId });
    expect(mv.status).toBe(201);
    expect(mv.body.status).toBe("pending");
    const pub = JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${me.id}` })).body);
    expect(pub.outsideExperience).toHaveLength(0);
    expect(pub.experience[0]).toMatchObject({ title: "Data Analyst", status: "pending", company: { id: companyId } });
    const notes = (await owner.req("GET", "/notifications")).body.map((n: any) => n.type);
    expect(notes).toContain("employment_approval_requested");
  });
});

describe("continue with Google or LinkedIn (21-22 Dec)", () => {
  const pending = async (token: string, provider: string, sub: string, email: string, verified = true, mins = 30) =>
    ctx.sql`INSERT INTO pending_social_signups (token_hash, provider, subject, email, email_verified, name, expires_at)
            VALUES (${sha256(token)}, ${provider}, ${sub}, ${email}, ${verified}, 'Neha Kapoor', now() + make_interval(mins => ${mins}))`;
  const complete = (token: string, over: Record<string, unknown> = {}) =>
    ctx.app.inject({ method: "POST", url: "/auth/social/complete", payload: { token, careerStage: "working", confirmAge18: true, acceptTerms: true, ...over } });

  it("both buttons stay hidden until their keys are set", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/auth/providers" });
    expect(JSON.parse(r.body)).toEqual({ google: false, linkedin: false });
    for (const p of ["google", "linkedin"]) {
      const s = await ctx.app.inject({ method: "GET", url: `/auth/${p}/start` });
      expect(s.statusCode).toBe(302);
      expect(s.headers.location).toMatch(/\/login\?social=off$/);
    }
    expect((await ctx.app.inject({ method: "GET", url: "/auth/facebook/start" })).statusCode).toBe(404);
  });

  it("a callback without the matching state is refused", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/auth/google/callback?code=abc&state=forged" });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toMatch(/social=failed&via=google$/);
  });

  for (const [provider, column] of [["google", "google_sub"], ["linkedin", "linkedin_sub"]] as const) {
    it(`${provider}: a new member finishes sign-up with career stage, 18+ and terms; no email link needed`, async () => {
      const token = `${provider}-test-token-0123456789abcdef`;
      const email = `neha.${provider}@example.com`;
      await pending(token, provider, `${provider}-sub-1`, email);
      const p = await ctx.app.inject({ method: "GET", url: `/auth/social/pending/${token}` });
      expect(JSON.parse(p.body)).toMatchObject({ provider, name: "Neha Kapoor", email });
      expect((await complete(token, { confirmAge18: false })).statusCode).toBe(400);
      expect((await complete(token)).statusCode).toBe(201);
      const [u] = await ctx.sql`SELECT ${ctx.sql(column)} AS sub, email_verified_at, password_hash FROM users WHERE email = ${email}`;
      expect(u).toMatchObject({ sub: `${provider}-sub-1`, password_hash: null });
      expect(u.email_verified_at).not.toBeNull();
      expect((await complete(token)).statusCode).toBe(400); // works once
    });
  }

  it("an email the provider has not verified gets a verification link", async () => {
    await pending("li-unverified-0123456789abcdef", "linkedin", "li-sub-u", "unverified@example.com", false);
    expect((await complete("li-unverified-0123456789abcdef")).statusCode).toBe(201);
    const [u] = await ctx.sql`SELECT email_verified_at FROM users WHERE email = 'unverified@example.com'`;
    expect(u.email_verified_at).toBeNull();
    const [m] = await ctx.sql`SELECT 1 FROM dev_outbox WHERE to_email = 'unverified@example.com'`;
    expect(m).toBeTruthy();
  });

  it("an expired sign-up cannot be finished", async () => {
    await pending("google-expired-0123456789abcdef", "google", "g-sub-2", "old@example.com", true, -1);
    expect((await complete("google-expired-0123456789abcdef")).statusCode).toBe(400);
  });
});

describe("an email that was never confirmed (Ritwick, 29 Dec; SF1, SF2)", () => {
  const linkedin = async (sub: string, email: string, verified = true) => {
    Object.assign(config, { linkedinClientId: "id", linkedinClientSecret: "secret" });
    vi.stubGlobal("fetch", async (url: unknown) => new Response(JSON.stringify(String(url).includes("accessToken") ? { access_token: "t" } : { sub, name: "Real Owner", email, email_verified: verified })));
    try {
      return await ctx.app.inject({ method: "GET", url: "/auth/linkedin/callback?code=c&state=s", cookies: { social_state: JSON.stringify({ state: "s", provider: "linkedin" }) } });
    } finally {
      vi.unstubAllGlobals();
      Object.assign(config, { linkedinClientId: "", linkedinClientSecret: "" });
    }
  };
  const login = async (email: string) => (await ctx.app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "correct horse battery" } })).statusCode;
  const sid = (r: any) => r.cookies.find((c: any) => c.name === "sid")?.value as string;

  it("the first person is locked out once the owner signs in with LinkedIn", async () => {
    const first = await signup(ctx.app, ctx.sql, { verify: false });
    const mail = (await lastEmail(ctx.sql, first.email))!.body.match(/token=([\w-]+)/)![1];
    await ctx.sql`UPDATE users SET google_sub = 'someone-elses-google' WHERE id = ${first.id}`;
    const r = await linkedin("owner-sub", first.email);
    expect((await ctx.app.inject({ method: "GET", url: "/me", cookies: { sid: sid(r) } })).statusCode).toBe(200);
    expect((await first.req("GET", "/me")).status).toBe(401);
    expect(await login(first.email)).toBe(401);
    expect((await ctx.app.inject({ method: "POST", url: "/auth/verify-email", payload: { token: mail } })).statusCode).toBe(400);
    const [u] = await ctx.sql`SELECT google_sub, linkedin_sub, password_hash, email_verified_at FROM users WHERE id = ${first.id}`;
    expect(u).toMatchObject({ google_sub: null, linkedin_sub: "owner-sub", password_hash: null });
    expect(u.email_verified_at).not.toBeNull();
    expect((await lastEmail(ctx.sql, first.email))!.subject).toBe("Your Cohort password was removed");
  });

  it("the same holds when the first person came through another, unconfirmed LinkedIn account", async () => {
    const first = await signup(ctx.app, ctx.sql, { verify: false });
    await ctx.sql`UPDATE users SET linkedin_sub = 'not-the-owner', password_hash = NULL WHERE id = ${first.id}`;
    expect(sid(await linkedin("owner-sub-2", first.email))).toBeTruthy();
    expect((await first.req("GET", "/me")).status).toBe(401);
    expect((await ctx.sql`SELECT linkedin_sub FROM users WHERE id = ${first.id}`)[0].linkedin_sub).toBe("owner-sub-2");
  });

  it("a member who confirmed their email keeps their password and sessions", async () => {
    const me = await signup(ctx.app, ctx.sql);
    expect(sid(await linkedin("member-sub", me.email))).toBeTruthy();
    expect((await me.req("GET", "/me")).status).toBe(200);
    expect(await login(me.email)).toBe(200);
  });

  it("a LinkedIn account with an unconfirmed email is not let into an existing account", async () => {
    const me = await signup(ctx.app, ctx.sql, { verify: false });
    const r = await linkedin("unconfirmed-sub", me.email, false);
    expect(r.headers.location).toMatch(/social=email_unverified/);
    expect(await login(me.email)).toBe(200);
  });

  it("a password reset on an unconfirmed account removes a linked sign-in", async () => {
    const first = await signup(ctx.app, ctx.sql, { verify: false });
    await ctx.sql`UPDATE users SET linkedin_sub = 'not-the-owner-3' WHERE id = ${first.id}`;
    await ctx.app.inject({ method: "POST", url: "/auth/forgot-password", payload: { email: first.email } });
    const token = (await lastEmail(ctx.sql, first.email))!.body.match(/token=([\w-]+)/)![1];
    expect((await ctx.app.inject({ method: "POST", url: "/auth/reset-password", payload: { token, password: "a brand new password" } })).statusCode).toBe(200);
    expect((await ctx.sql`SELECT linkedin_sub FROM users WHERE id = ${first.id}`)[0].linkedin_sub).toBeNull();
  });

  it("the one-time clean-up reaches accounts linked before the fix, and only those", async () => {
    const before = await signup(ctx.app, ctx.sql, { verify: false }); // linked without ever opening an email link
    const opened = await signup(ctx.app, ctx.sql, { verify: false }); // confirmed by email, linked later
    const reset = await signup(ctx.app, ctx.sql, { verify: false }); // linked, then set a password from a reset link
    const token = (await lastEmail(ctx.sql, opened.email))!.body.match(/token=([\w-]+)/)![1];
    await ctx.app.inject({ method: "POST", url: "/auth/verify-email", payload: { token } });
    for (const p of [before, opened, reset]) await ctx.sql`UPDATE users SET google_sub = ${"g-" + p.id}, email_verified_at = coalesce(email_verified_at, now() - interval '1 day') WHERE id = ${p.id}`;
    await ctx.sql`INSERT INTO one_time_codes (user_id, purpose, code_hash, expires_at, used_at) VALUES (${reset.id}, 'reset_password', 'x', now(), now())`;
    await ctx.sql.unsafe(await readFile(new URL("../src/db/migrations/028_unconfirmed_signups.sql", import.meta.url), "utf8"));
    expect(await login(before.email)).toBe(401);
    expect((await before.req("GET", "/me")).status).toBe(401);
    for (const p of [opened, reset]) {
      expect(await login(p.email)).toBe(200);
      expect((await p.req("GET", "/me")).status).toBe(200);
    }
  });
});
