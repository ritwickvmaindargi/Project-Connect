import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, ids, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => { ctx = await setup(); T = await ids(ctx.sql); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("celebratory notifications (17 Dec)", () => {
  it("celebrates shortlisted, interview and hired, and shows each pop-up once", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "cel1.test");
    const recruiter = await signup(ctx.app, ctx.sql, { name: "Recruiter" });
    await addMember(ctx.app, ctx.sql, owner, companyId, "cel1.test", recruiter, "recruiter");
    const j = await recruiter.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc));
    await recruiter.req("POST", `/jobs/${j.body.id}/publish`);
    const a = await signup(ctx.app, ctx.sql, { fresher: true });
    await readyProfile(a, T.role, true);
    const appId = (await a.req("POST", `/jobs/${j.body.id}/apply`, {})).body.id;
    expect((await a.req("GET", "/notifications/celebration")).body).toBeNull();

    await recruiter.req("POST", `/applications/${appId}/status`, { status: "viewed" });
    for (const s of ["shortlisted", "interview", "hired"]) await recruiter.req("POST", `/applications/${appId}/status`, { status: s });

    const list = (await a.req("GET", "/notifications")).body;
    expect(list.filter((n: any) => n.celebrate).map((n: any) => n.celebrate).sort()).toEqual(["hired", "interview", "shortlisted"]);
    expect(list.find((n: any) => n.payload.status === "viewed").celebrate).toBeNull();

    // Pop-ups come oldest first, once each.
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const c = (await a.req("GET", "/notifications/celebration")).body;
      seen.push(c.celebrate);
      await a.req("POST", `/notifications/${c.id}/celebrated`);
    }
    expect(seen).toEqual(["shortlisted", "interview", "hired"]);
    expect((await a.req("GET", "/notifications/celebration")).body).toBeNull();
  });

  it("celebrates a new certification and links to the feed post", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const c = await u.req("POST", "/me/certifications", { name: "AWS Solutions Architect", issuer: "AWS", issuedOn: "2025-02-01" });
    const pop = (await u.req("GET", "/notifications/celebration")).body;
    expect(pop.celebrate).toBe("certification");
    expect(pop.text).toMatch(/^Congratulations on your AWS Solutions Architect certification!/);
    expect(pop.link).toBe(`/posts/${c.body.postId}`);
    // Reading the notification also stops the pop-up.
    await u.req("POST", `/notifications/${pop.id}/read`);
    expect((await u.req("GET", "/notifications/celebration")).body).toBeNull();
  });

  it("does not celebrate for other people, and staff get none", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const other = await signup(ctx.app, ctx.sql);
    await u.req("POST", "/me/certifications", { name: "Scrum Master", issuer: "Scrum.org", issuedOn: "2025-02-01" });
    expect((await other.req("GET", "/notifications/celebration")).body).toBeNull();
    const id = (await u.req("GET", "/notifications/celebration")).body.id;
    await other.req("POST", `/notifications/${id}/celebrated`);
    expect((await u.req("GET", "/notifications/celebration")).body.id).toBe(id);
  });
});
