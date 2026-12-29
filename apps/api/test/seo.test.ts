import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ids, setup, signup, validJob, verifiedCompany, type Client } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let I: Awaited<ReturnType<typeof ids>>;
let co: Awaited<ReturnType<typeof verifiedCompany>>;
let admin: Client;
const anon = async (url: string) => {
  const r = await ctx.app.inject({ method: "GET", url });
  return { status: r.statusCode, body: JSON.parse(r.body) };
};
const openJob = async (over: Record<string, unknown> = {}) => {
  const d = await co.owner.req("POST", `/companies/${co.companyId}/jobs`, validJob(I.role, I.loc, over));
  if (d.status !== 201) throw new Error(JSON.stringify(d.body));
  const p = await co.owner.req("POST", `/jobs/${d.body.id}/publish`);
  if (p.status !== 200) throw new Error(JSON.stringify(p.body));
  return d.body.id as string;
};
const withEducation = (c: Client) => c.req("POST", "/me/education", { institution: "Pune University", degree: "BSc", field: "Physics", startYear: 2015, endYear: 2018 });
const mapIds = async (k: string) => (await anon("/seo/sitemap")).body[k].map((x: any) => x.id);

beforeAll(async () => {
  ctx = await setup();
  I = await ids(ctx.sql);
  co = await verifiedCompany(ctx.app, ctx.sql, "acme-seo.com");
  admin = await signup(ctx.app, ctx.sql, { name: "Platform Admin" });
  await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("role and city job pages (GS3)", () => {
  it("lists a role and city only from five open jobs, and works out facts from those jobs", async () => {
    const jobs: string[] = [];
    for (let i = 0; i < 4; i++) jobs.push(await openJob({ title: `Backend Engineer ${i}` }));
    expect((await anon("/seo/job-pages")).body.pairs).toEqual([]);
    const small = await anon("/seo/job-page?role=backend-engineer&city=bengaluru");
    expect(small.body).toMatchObject({ total: 4, listed: false });
    jobs.push(await openJob({ title: "Backend Engineer 4", workMode: "remote" }));
    const pages = (await anon("/seo/job-pages")).body;
    expect(pages.pairs).toEqual([{ role: { slug: "backend-engineer", name: "Backend Engineer" }, city: { slug: "bengaluru", name: "Bengaluru" }, jobs: 5 }]);
    const d = (await anon("/seo/job-page?role=backend-engineer&city=bengaluru")).body;
    expect(d).toMatchObject({ total: 5, listed: true, facts: { remote: 1, hybrid: 4, thisWeek: 5, employers: [{ name: "ACME-SEO", jobs: 5 }] } });
    expect(d.items).toHaveLength(5);
    await ctx.sql`UPDATE jobs SET status = 'finalized' WHERE id = ${jobs[0]}`;
    expect((await anon("/seo/job-pages")).body.pairs).toEqual([]);
    expect(await mapIds("jobs")).not.toContain(jobs[0]);
    expect(await mapIds("jobs")).toContain(jobs[1]);
  });

  it("says not found for unknown roles, cities with no jobs, and pages past the end", async () => {
    for (const q of ["role=space-pirate", "city=pune", "role=backend-engineer&page=9"]) expect((await anon(`/seo/job-page?${q}`)).status).toBe(404);
    expect((await anon("/seo/job-page")).status).toBe(400);
  });
});

describe("member profiles on Google (GS5-GS7)", () => {
  it("lists a member with something on their profile, and stops when they turn it off", async () => {
    const m = await signup(ctx.app, ctx.sql, { name: "Listed Lata" });
    expect(await mapIds("people")).not.toContain(m.id); // an empty profile
    await withEducation(m);
    expect(await mapIds("people")).toContain(m.id);
    expect((await anon(`/users/${m.id}`)).body.googleListed).toBe(true);
    expect((await m.req("PUT", "/me/google-listing", { on: false })).status).toBe(200);
    expect((await m.req("GET", "/me/google-listing")).body.on).toBe(false);
    expect(await mapIds("people")).not.toContain(m.id);
    const p = await anon(`/users/${m.id}`);
    expect(p.status).toBe(200); // the profile still opens from a link
    expect(p.body.googleListed).toBe(false);
  });

  it("does not list earlier members until they have been told; new members see no notice", async () => {
    const m = await signup(ctx.app, ctx.sql, { name: "Earlier Esha" });
    await withEducation(m);
    expect((await m.req("GET", "/me")).body.googleListingNotice).toBe(false);
    await ctx.sql`UPDATE users SET google_listing_told_at = NULL WHERE id = ${m.id}`;
    expect((await m.req("GET", "/me")).body.googleListingNotice).toBe(true);
    expect(await mapIds("people")).not.toContain(m.id);
    await m.req("POST", "/me/google-listing/notice-shown");
    expect((await m.req("GET", "/me")).body.googleListingNotice).toBe(false);
    expect(await mapIds("people")).toContain(m.id);
  });

  it("never lists suspended, unconfirmed or staff accounts, and staff have no switch", async () => {
    const m = await signup(ctx.app, ctx.sql, { name: "Sana" });
    await withEducation(m);
    await ctx.sql`UPDATE users SET status = 'suspended' WHERE id = ${m.id}`;
    expect(await mapIds("people")).not.toContain(m.id);
    await ctx.sql`UPDATE users SET status = 'active', email_verified_at = NULL WHERE id = ${m.id}`;
    expect(await mapIds("people")).not.toContain(m.id);
    expect(await mapIds("people")).not.toContain(admin.id);
    expect((await admin.req("GET", "/me/google-listing")).status).toBe(403);
  });

  it("a diary follows its author's switch and that of everyone tagged; company blogs are listed", async () => {
    const a = await signup(ctx.app, ctx.sql, { name: "Author Anu" }), t = await signup(ctx.app, ctx.sql, { name: "Tagged Tej" });
    await withEducation(a); await withEducation(t);
    const [topic] = await ctx.sql`SELECT id FROM topics WHERE active AND industry = 'it' LIMIT 1`;
    const d = await a.req("POST", "/posts", { type: "diary", body: "Shipped our new search today and learned a lot about indexes.", topicId: topic.id });
    expect(d.status).toBe(201);
    expect((await anon(`/posts/${d.body.id}`)).body.googleListed).toBe(true);
    await ctx.sql`INSERT INTO post_tags (post_id, user_id) VALUES (${d.body.id}, ${t.id})`;
    await t.req("PUT", "/me/google-listing", { on: false });
    expect((await anon(`/posts/${d.body.id}`)).body.googleListed).toBe(false);
    expect(await mapIds("posts")).not.toContain(d.body.id);
    await t.req("PUT", "/me/google-listing", { on: true });
    expect(await mapIds("posts")).toContain(d.body.id);
    await a.req("PUT", "/me/google-listing", { on: false });
    expect(await mapIds("posts")).not.toContain(d.body.id);
    const b = await co.owner.req("POST", `/companies/${co.companyId}/blogs`, { title: "How we hire", topicId: topic.id, body: "We reply to everyone. ".repeat(10), publish: true });
    expect(await mapIds("posts")).toContain(b.body.id);
  });

  it("lists verified companies, not unverified ones or the platform's own page", async () => {
    expect((await anon(`/companies/${co.companyId}`)).body.googleListed).toBe(true);
    expect(await mapIds("companies")).toContain(co.companyId);
    await ctx.sql`UPDATE companies SET is_platform = true WHERE id = ${co.companyId}`;
    expect(await mapIds("companies")).not.toContain(co.companyId);
    await ctx.sql`UPDATE companies SET is_platform = false, verification_status = 'unverified' WHERE id = ${co.companyId}`;
    expect((await anon(`/companies/${co.companyId}`)).body.googleListed).toBe(false);
    expect(await mapIds("companies")).not.toContain(co.companyId);
  });
});
