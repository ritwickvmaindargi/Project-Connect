import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lastEmail, setup, signup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("accounts (ACC-01..04)", () => {
  it("requires age and terms at sign-up", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/auth/signup", payload: { email: "x@example.com", password: "long enough pw", name: "X", careerStage: "working", confirmAge18: false, acceptTerms: true } });
    expect(r.statusCode).toBe(400);
    expect(JSON.parse(r.body).error.message).toMatch(/18/);
  });

  it("is 18+ only: sign-up confirms 18 or over, so new members never see the separate tick (21 Dec)", async () => {
    const u = await signup(ctx.app, ctx.sql);
    expect((await u.req("GET", "/me")).body.account.adultConfirmed).toBe(true);
    const kinds = (await ctx.sql`SELECT kind FROM consents WHERE user_id = ${u.id} ORDER BY kind`).map((r) => r.kind);
    expect(kinds).toEqual(["age18", "privacy", "terms"]);
  });

  it("blocks following until the email is verified, then verifies via the emailed link", async () => {
    const u = await signup(ctx.app, ctx.sql, { verify: false });
    const other = await signup(ctx.app, ctx.sql);
    expect((await u.req("POST", "/follows", { targetType: "user", targetId: other.id })).status).toBe(403);
    const mail = await lastEmail(ctx.sql, u.email);
    const token = mail!.body.match(/token=([\w-]+)/)![1];
    expect((await ctx.app.inject({ method: "POST", url: "/auth/verify-email", payload: { token } })).statusCode).toBe(200);
    expect((await u.req("POST", "/follows", { targetType: "user", targetId: other.id })).status).toBe(200);
    const me = await u.req("GET", "/me");
    expect(me.body.account.emailVerified).toBe(true);
  });

  it("locks the account after 5 failed logins", async () => {
    const u = await signup(ctx.app, ctx.sql);
    for (let i = 0; i < 5; i++) {
      const r = await ctx.app.inject({ method: "POST", url: "/auth/login", payload: { email: u.email, password: "wrong password" } });
      expect(r.statusCode).toBe(401);
    }
    const locked = await ctx.app.inject({ method: "POST", url: "/auth/login", payload: { email: u.email, password: "correct horse battery" } });
    expect(locked.statusCode).toBe(429);
  });

  it("resets the password and signs out other sessions", async () => {
    const u = await signup(ctx.app, ctx.sql);
    await ctx.app.inject({ method: "POST", url: "/auth/forgot-password", payload: { email: u.email } });
    const token = (await lastEmail(ctx.sql, u.email))!.body.match(/token=([\w-]+)/)![1];
    const r = await ctx.app.inject({ method: "POST", url: "/auth/reset-password", payload: { token, password: "a brand new password" } });
    expect(r.statusCode).toBe(200);
    expect((await u.req("GET", "/me")).status).toBe(401);
    const login = await ctx.app.inject({ method: "POST", url: "/auth/login", payload: { email: u.email, password: "a brand new password" } });
    expect(login.statusCode).toBe(200);
  });

  it("requires the CSRF header for cookie-authenticated writes", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const cookie = `sid=${u.token}`;
    const without = await ctx.app.inject({ method: "PATCH", url: "/me/profile", headers: { cookie }, payload: { headline: "Hi" } });
    expect(without.statusCode).toBe(403);
    const withHeader = await ctx.app.inject({ method: "PATCH", url: "/me/profile", headers: { cookie, "x-connect-csrf": "1" }, payload: { headline: "Hi" } });
    expect(withHeader.statusCode).toBe(200);
  });

  it("exports data and deletes the account", async () => {
    const u = await signup(ctx.app, ctx.sql, { name: "Leaving Soon" });
    const exp = await u.req("GET", "/me/export");
    expect(exp.status).toBe(200);
    expect(exp.body.account.email).toBe(u.email);
    expect(exp.body.consents.length).toBe(3);
    expect((await u.req("DELETE", "/me")).status).toBe(200);
    expect((await u.req("GET", "/me")).status).toBe(401);
    const pub = await ctx.app.inject({ method: "GET", url: `/users/${u.id}` });
    expect(pub.statusCode).toBe(404);
  });
});
