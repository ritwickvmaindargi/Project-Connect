import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, type Client, setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let topicId: number;
beforeAll(async () => {
  ctx = await setup();
  topicId = (await ctx.sql`SELECT id FROM topics WHERE active AND industry IS NOT NULL LIMIT 1`)[0].id;
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const types = async (c: Client) => (await c.req("GET", "/notifications")).body.map((n: any) => n.type);

describe("tagging in your own posts (17 Dec)", () => {
  it("tags your company, verified colleagues and followers; nobody else", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "tagco.test");
    const other = await verifiedCompany(ctx.app, ctx.sql, "otherco.test");
    const me = await signup(ctx.app, ctx.sql, { name: "Meera Author" });
    const colleague = await signup(ctx.app, ctx.sql, { name: "Colin Colleague" });
    const follower = await signup(ctx.app, ctx.sql, { name: "Fay Follower" });
    const stranger = await signup(ctx.app, ctx.sql, { name: "Stan Stranger" });
    const blocker = await signup(ctx.app, ctx.sql, { name: "Bea Blocker" });
    await addMember(ctx.app, ctx.sql, owner, companyId, "tagco.test", me, "recruiter");
    await addMember(ctx.app, ctx.sql, owner, companyId, "tagco.test", colleague, "recruiter");
    await follower.req("POST", "/follows", { targetType: "user", targetId: me.id });
    await blocker.req("POST", "/follows", { targetType: "user", targetId: me.id });
    await blocker.req("POST", "/blocks", { targetType: "user", targetId: me.id, kind: "block" });

    const t = (await me.req("GET", "/me/taggable")).body;
    expect(t.companies.map((c: any) => c.id)).toEqual([companyId]);
    const people = Object.fromEntries(t.people.map((p: any) => [p.id, p]));
    expect(people[colleague.id]).toMatchObject({ colleague: true, follower: false });
    expect(people[owner.id]).toMatchObject({ colleague: true });
    expect(people[follower.id]).toMatchObject({ colleague: false, follower: true });
    expect(people[stranger.id]).toBeUndefined();
    expect(people[blocker.id]).toBeUndefined(); // blocked me
    expect(people[me.id]).toBeUndefined();
    expect((await me.req("GET", "/me/taggable?q=fay")).body.people.map((p: any) => p.id)).toEqual([follower.id]);

    const bad = await me.req("POST", "/posts", { body: "Shipped it", topicId, taggedUserIds: [stranger.id] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/verified colleagues and people who follow you/);
    expect((await me.req("POST", "/posts", { body: "Shipped it", topicId, taggedCompanyId: other.companyId })).status).toBe(400);

    const p = await me.req("POST", "/posts", { body: "Shipped the new search with the team", topicId, taggedUserIds: [colleague.id, follower.id], taggedCompanyId: companyId });
    expect(p.status).toBe(201);
    expect(p.body.tagged.map((x: any) => x.id).sort()).toEqual([colleague.id, follower.id].sort());
    expect(p.body.taggedCompanies.map((x: any) => x.id)).toEqual([companyId]);
    expect((await owner.req("GET", `/posts/${p.body.id}`)).body.taggedCompanies[0].viewerCanRemove).toBe(true);
    expect(p.body.taggedCompanies[0].viewerCanRemove).toBe(false); // the author is only a recruiter
    expect(await types(colleague)).toContain("post_tagged");
    expect(await types(follower)).toContain("post_tagged");
    expect(await types(owner)).toContain("post_tagged"); // company Owner hears about the company tag

    // Tagged people can remove their own tag; company Owners/Admins can remove the company tag, others cannot.
    expect((await follower.req("GET", `/posts/${p.body.id}`)).body.viewerTagged).toBe(true);
    expect((await follower.req("DELETE", `/posts/${p.body.id}/tags/me`)).status).toBe(200);
    expect((await colleague.req("DELETE", `/posts/${p.body.id}/company-tags/${companyId}`)).status).toBe(403);
    expect((await owner.req("DELETE", `/posts/${p.body.id}/company-tags/${companyId}`)).status).toBe(200);
    const after = (await stranger.req("GET", `/posts/${p.body.id}`)).body;
    expect(after.tagged.map((x: any) => x.id)).toEqual([colleague.id]);
    expect(after.taggedCompanies).toEqual([]);
  });

  it("a person with no verified current job can tag followers but no company", async () => {
    const me = await signup(ctx.app, ctx.sql);
    const fan = await signup(ctx.app, ctx.sql);
    await fan.req("POST", "/follows", { targetType: "user", targetId: me.id });
    const t = (await me.req("GET", "/me/taggable")).body;
    expect(t.companies).toEqual([]);
    expect(t.people.map((p: any) => p.id)).toEqual([fan.id]);
  });
});

describe("Fresher and Student career stages (17 Dec)", () => {
  const entry = (companyId: string) => ({ companyId, title: "Intern", employmentType: "full_time", startDate: "2025-01-01", isCurrent: true });

  it("Students and Freshers cannot add work experience or create a company", async () => {
    const { companyId } = await verifiedCompany(ctx.app, ctx.sql, "stage.test");
    const student = await signup(ctx.app, ctx.sql);
    expect((await student.req("PATCH", "/me/profile", { careerStage: "student" })).status).toBe(200);
    const prof = (await student.req("GET", "/me")).body.profile ?? (await student.req("GET", `/users/${student.id}`)).body;
    expect(prof).toMatchObject({ careerStage: "student", isStudent: true, isFresher: false });

    const r = await student.req("POST", "/me/employment", entry(companyId));
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/Students cannot add work experience/);
    const c = await student.req("POST", "/companies", {
      name: "Startup", type: "company", industry: "it", sizeBand: "1-10", website: "https://studentco.test", domain: "studentco.test", yourTitle: "Founder", yourStartDate: "2025-01-01",
    });
    expect(c.status).toBe(403);

    const fresher = await signup(ctx.app, ctx.sql, { fresher: true });
    const f = await fresher.req("POST", "/me/employment", entry(companyId));
    expect(f.status).toBe(403);
    expect(f.body.error.message).toMatch(/Freshers cannot add work experience/);

    // Back to Working professional: experience can be added again.
    await student.req("PATCH", "/me/profile", { careerStage: "working" });
    expect((await student.req("POST", "/me/employment", entry(companyId))).status).toBe(201);
  });

  it("cannot switch to Fresher or Student while you still have work experience", async () => {
    const { companyId } = await verifiedCompany(ctx.app, ctx.sql, "switch.test");
    const u = await signup(ctx.app, ctx.sql);
    const e = await u.req("POST", "/me/employment", entry(companyId));
    const r = await u.req("PATCH", "/me/profile", { careerStage: "student" });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/Remove your work experience entries first/);
    await u.req("DELETE", `/me/employment/${e.body.id}`);
    expect((await u.req("PATCH", "/me/profile", { careerStage: "fresher" })).status).toBe(200);
  });

  it("Students can sign up as Students and apply without experience", async () => {
    const r = await ctx.app.inject({
      method: "POST", url: "/auth/signup",
      payload: { email: `stu${Date.now()}@example.com`, password: "correct horse battery", name: "Stu Dent", careerStage: "student", confirmAge18: true, acceptTerms: true },
    });
    expect(r.statusCode).toBe(201);
    const { userId } = JSON.parse(r.body);
    const [p] = await ctx.sql`SELECT career_stage FROM employee_profiles WHERE user_id = ${userId}`;
    expect(p.career_stage).toBe("student");
  });
});
