import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256 } from "../src/lib/crypto.js";
import { setup, signup, verifiedCompany } from "./helpers.js";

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
