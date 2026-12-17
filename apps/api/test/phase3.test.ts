import sharp from "sharp";
import { LIMITS } from "@connect/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepMedia } from "../src/sweeps.js";
import { addMember, type Client, ids, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
beforeAll(async () => { ctx = await setup(); T = await ids(ctx.sql); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const types = async (c: Client) => (await c.req("GET", "/notifications")).body.map((n: any) => n.type);

/** A JPEG with EXIF data (camera make and GPS-like comment) to check it is stripped. */
async function jpeg(w = 1200, h = 800) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 10, g: 120, b: 110 } } })
    .jpeg().withExif({ IFD0: { Make: "SecretCam", ImageDescription: "home address" } }).toBuffer();
}
async function upload(c: Client, url: string, body: Buffer, type = "image/jpeg", method = "PUT") {
  const r = await ctx.app.inject({ method: method as any, url, payload: body, headers: { authorization: `Bearer ${c.token}`, "content-type": type } });
  return { status: r.statusCode, body: JSON.parse(r.body) };
}
const get = (url: string) => ctx.app.inject({ method: "GET", url });

describe("profile picture (EMP-01)", () => {
  it("uploads, crops to a square WebP without EXIF, shows on profile and posts, and replaces the old one", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const r = await upload(u, "/me/avatar", await jpeg());
    expect(r.status).toBe(200);
    expect(r.body.avatarUrl).toMatch(/^\/api\/media\/[0-9a-f-]{36}$/);
    const img = await get(r.body.avatarUrl.replace("/api", ""));
    expect(img.headers["content-type"]).toBe("image/webp");
    const meta = await sharp(img.rawPayload).metadata();
    expect([meta.width, meta.height]).toEqual([400, 400]);
    expect(meta.exif).toBeUndefined();
    expect((await u.req("GET", `/users/${u.id}`)).body.avatarUrl).toBe(r.body.avatarUrl);

    const r2 = await upload(u, "/me/avatar", await jpeg(500, 500));
    expect((await get(r.body.avatarUrl.replace("/api", ""))).statusCode).toBe(404); // old picture removed
    await u.req("POST", "/posts", { body: "Hello", topicId: (await ctx.sql`SELECT id FROM topics LIMIT 1`)[0].id });
    const feed = (await u.req("GET", `/users/${u.id}/posts`)).body.items;
    expect(feed[0].author.avatarUrl).toBe(r2.body.avatarUrl);
    expect((await u.req("DELETE", "/me/avatar")).status).toBe(200);
    expect((await u.req("GET", `/users/${u.id}`)).body.avatarUrl).toBeNull();
  });

  it("rejects files that are not JPG, PNG or WebP", async () => {
    const u = await signup(ctx.app, ctx.sql);
    expect((await upload(u, "/me/avatar", Buffer.from("not an image at all"))).status).toBe(400);
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).gif().toBuffer();
    expect((await upload(u, "/me/avatar", gif, "image/jpeg")).status).toBe(400);
  });
});

describe("team photos (POST-03)", () => {
  it("posts photos with tagged employees, who are notified and can remove their tag (tag consent criterion)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "photos.test");
    const emp = await signup(ctx.app, ctx.sql, { name: "Tagged Person" });
    await addMember(ctx.app, ctx.sql, owner, companyId, "photos.test", emp, "recruiter");
    const outsider = await signup(ctx.app, ctx.sql, { name: "Outsider" });

    // Recruiters cannot post for the company.
    expect((await upload(emp, `/companies/${companyId}/media`, await jpeg(), "image/jpeg", "POST")).status).toBe(403);
    const m1 = await upload(owner, `/companies/${companyId}/media`, await jpeg(3000, 2000), "image/jpeg", "POST");
    const m2 = await upload(owner, `/companies/${companyId}/media`, await jpeg(), "image/png".replace("png", "jpeg"), "POST");
    expect(m1.status).toBe(201);
    expect(m1.body.width).toBe(1600); // long side limited

    const people = (await owner.req("GET", `/companies/${companyId}/taggable-people`)).body.map((p: any) => p.id);
    expect(people).toContain(emp.id);
    expect(people).not.toContain(outsider.id);

    const bad = await owner.req("POST", `/companies/${companyId}/team-photos`, { mediaIds: [m1.body.id], caption: "Offsite", taggedUserIds: [outsider.id] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/verified current employees/);

    const p = await owner.req("POST", `/companies/${companyId}/team-photos`, { mediaIds: [m1.body.id, m2.body.id], caption: "Team offsite in Coorg", taggedUserIds: [emp.id] });
    expect(p.status).toBe(201);
    expect(p.body).toMatchObject({ type: "team_photo", body: "Team offsite in Coorg", author: { type: "company" } });
    expect(p.body.photos.map((x: any) => x.id)).toEqual([m1.body.id, m2.body.id]);
    expect(p.body.tagged.map((t: any) => t.id)).toEqual([emp.id]);
    expect(await types(emp)).toContain("photo_tagged");

    // Photos cannot be reused in a second post.
    expect((await owner.req("POST", `/companies/${companyId}/team-photos`, { mediaIds: [m1.body.id] })).status).toBe(400);

    expect((await emp.req("GET", `/posts/${p.body.id}`)).body.viewerTagged).toBe(true);
    expect((await emp.req("DELETE", `/posts/${p.body.id}/tags/me`)).status).toBe(200);
    expect((await emp.req("GET", `/posts/${p.body.id}`)).body.tagged).toEqual([]);
    // Counts toward the company's 2 posts a day.
    expect((await owner.req("GET", "/me/post-quota")).body.companies[0].used).toBe(1);
  });

  it("removes unattached uploads after a day", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "sweep.test");
    const m = await upload(owner, `/companies/${companyId}/media`, await jpeg(), "image/jpeg", "POST");
    expect(await sweepMedia(ctx.sql, new Date(Date.now() + 2 * 864e5))).toBeGreaterThan(0);
    expect((await get(`/media/${m.body.id}`)).statusCode).toBe(404);
  });

  it("lets a company upload a logo", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "logo.test");
    const r = await upload(owner, `/companies/${companyId}/logo`, await jpeg());
    expect(r.status).toBe(200);
    expect((await owner.req("GET", `/companies/${companyId}`)).body.logoUrl).toBe(r.body.logoUrl);
  });
});

describe("off-topic flags", () => {
  it("takes a post out of its topic after 20 readers flag it (Q4), notifies the author, and lets a moderator keep it", async () => {
    const author = await signup(ctx.app, ctx.sql);
    const [topic] = await ctx.sql`SELECT id FROM topics ORDER BY id LIMIT 1`;
    const p = (await author.req("POST", "/posts", { body: "Cricket score update", topicId: topic.id })).body;
    expect((await author.req("PUT", `/posts/${p.id}/off-topic`)).status).toBe(403); // not your own
    expect((await author.req("GET", `/posts/${p.id}`)).body.canFlagOffTopic).toBe(false);

    const N = LIMITS.offTopicFlagThreshold;
    expect(N).toBe(20);
    const readers = await Promise.all(Array.from({ length: N }, () => signup(ctx.app, ctx.sql)));
    const inTopic = async () => (await readers[0].req("GET", `/feed/explore?topicId=${topic.id}`)).body.items.some((i: any) => i.post.id === p.id);
    for (const r of readers.slice(0, N - 1)) expect((await r.req("PUT", `/posts/${p.id}/off-topic`)).status).toBe(200);
    expect(await inTopic()).toBe(true);
    await readers[N - 1].req("PUT", `/posts/${p.id}/off-topic`);
    expect(await inTopic()).toBe(false);
    const view = (await readers[0].req("GET", `/posts/${p.id}`)).body;
    expect(view).toMatchObject({ offTopic: true, viewerFlaggedOffTopic: true });
    expect(await types(author)).toContain("post_off_topic");
    // Still in the general feed and reachable by link.
    expect((await readers[0].req("GET", "/feed/explore")).body.items.some((i: any) => i.post.id === p.id)).toBe(true);

    // Taking a flag back below the threshold restores it.
    await readers[N - 1].req("DELETE", `/posts/${p.id}/off-topic`);
    expect(await inTopic()).toBe(true);
    await readers[N - 1].req("PUT", `/posts/${p.id}/off-topic`);
    expect(await inTopic()).toBe(false);

    // Moderator review: keep it in the topic; later flags for this topic no longer move it.
    const mod = await signup(ctx.app, ctx.sql);
    await ctx.sql`UPDATE users SET platform_role = 'moderator' WHERE id = ${mod.id}`;
    const queue = (await mod.req("GET", "/admin/off-topic")).body;
    expect(queue.find((q: any) => q.id === p.id)).toMatchObject({ flags: N });
    await mod.req("POST", `/admin/posts/${p.id}/off-topic`, { keep: true });
    expect(await inTopic()).toBe(true);
    const r4 = await signup(ctx.app, ctx.sql);
    await r4.req("PUT", `/posts/${p.id}/off-topic`);
    expect(await inTopic()).toBe(true);
    expect((await mod.req("GET", "/admin/off-topic")).body.find((q: any) => q.id === p.id)).toBeUndefined();
  });

  it("does not allow flagging posts without a topic", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const c = await u.req("POST", "/me/certifications", { name: "Some course", issuer: "Somewhere", issuedOn: "2024-01-01" });
    const other = await signup(ctx.app, ctx.sql);
    expect((await other.req("PUT", `/posts/${c.body.postId}/off-topic`)).status).toBe(400);
  });
});

describe("certifications", () => {
  it("are posted to the feed automatically and linked to the certification list by name", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const c = await u.req("POST", "/me/certifications", { name: "certified kubernetes administrator (cka)", issuer: "x", issuedOn: "2025-02-01", shareNote: "Finally!" });
    expect(c.status).toBe(201);
    expect(c.body.shared).toBe(true);
    const post = (await u.req("GET", `/posts/${c.body.postId}`)).body;
    expect(post).toMatchObject({ type: "achievement", body: "Finally!", achievement: { kind: "certification" } });
    const prof = (await u.req("GET", "/me")).body.profile;
    expect(prof.certifications[0].catalogId).not.toBeNull();
    // An unverified email cannot post, but the certification is still saved.
    const v = await signup(ctx.app, ctx.sql, { verify: false });
    const c2 = await v.req("POST", "/me/certifications", { name: "X", issuer: "Y", issuedOn: "2024-01-01" });
    expect(c2.status).toBe(201);
    expect(c2.body.shared).toBe(false);
  });
});

describe("must-have certifications on jobs", () => {
  it("allow up to 2 from the list, and block applicants who do not have them (or only expired ones)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "certs.test");
    const [aws, cka, tf] = await ctx.sql`SELECT id, name FROM cert_catalog ORDER BY id LIMIT 3`;
    expect((await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc, { requiredCertIds: [aws.id, cka.id, tf.id] }))).status).toBe(400);
    const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc, { requiredCertIds: [aws.id, cka.id] }));
    expect(j.status).toBe(201);
    await owner.req("POST", `/jobs/${j.body.id}/publish`);
    // A partial edit keeps the must-haves (and skills) as they were.
    await owner.req("PATCH", `/jobs/${j.body.id}`, { title: "Cloud Engineer" });
    const job = (await owner.req("GET", `/jobs/${j.body.id}`)).body;
    expect(job.requiredCertifications.map((c: any) => c.id).sort()).toEqual([aws.id, cka.id].sort());

    const a = await signup(ctx.app, ctx.sql, { fresher: true });
    await readyProfile(a, T.role, true);
    expect((await a.req("GET", `/jobs/${j.body.id}`)).body.viewerMissingCertifications).toHaveLength(2);
    let r = await a.req("POST", `/jobs/${j.body.id}/apply`, {});
    expect(r.status).toBe(422);
    expect(r.body.error.details).toHaveLength(2);

    await a.req("POST", "/me/certifications", { catalogId: aws.id, name: "ignored", issuer: "ignored", issuedOn: "2020-01-01", expiresOn: "2023-01-01" });
    r = await a.req("POST", `/jobs/${j.body.id}/apply`, {});
    expect(r.body.error.details).toHaveLength(2); // expired does not count
    await a.req("POST", "/me/certifications", { catalogId: aws.id, name: "x", issuer: "x", issuedOn: "2024-01-01" });
    await a.req("POST", "/me/certifications", { catalogId: cka.id, name: "x", issuer: "x", issuedOn: "2024-01-01" });
    expect((await a.req("GET", `/jobs/${j.body.id}`)).body.viewerMissingCertifications).toEqual([]);
    expect((await a.req("POST", `/jobs/${j.body.id}/apply`, {})).status).toBe(201);
  });
});

describe("saved jobs (SRCH-05)", () => {
  it("saves and unsaves jobs, marked in search and listed with their status", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "saved.test");
    const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc));
    await owner.req("POST", `/jobs/${j.body.id}/publish`);
    const u = await signup(ctx.app, ctx.sql);
    expect((await u.req("PUT", `/me/saved-jobs/${j.body.id}`)).status).toBe(200);
    expect((await u.req("PUT", `/me/saved-jobs/${j.body.id}`)).status).toBe(200); // idempotent
    expect((await u.req("GET", `/jobs/${j.body.id}`)).body.viewerSaved).toBe(true);
    expect((await u.req("GET", `/jobs?companyId=${companyId}`)).body.items[0].viewerSaved).toBe(true);
    await owner.req("POST", `/jobs/${j.body.id}/finalize`, {});
    const list = (await u.req("GET", "/me/saved-jobs")).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: j.body.id, status: "finalized", applied: false });
    await u.req("DELETE", `/me/saved-jobs/${j.body.id}`);
    expect((await u.req("GET", "/me/saved-jobs")).body).toEqual([]);
  });
});

describe("follow suggestions (FOL-03)", () => {
  it("suggests people from shared companies first, then same role and industry, never people already followed or blocked", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "suggest.test");
    const me = await signup(ctx.app, ctx.sql, { name: "Me Suggest" });
    await me.req("PATCH", "/me/profile", { primaryRoleId: T.role, industry: "it" });
    await me.req("POST", "/me/employment", { companyId, title: "Dev", employmentType: "full_time", startDate: "2022-01-01", isCurrent: true });
    const sameRole = await signup(ctx.app, ctx.sql, { name: "Same Role" });
    await sameRole.req("PATCH", "/me/profile", { primaryRoleId: T.role, industry: "it" });
    const blocked = await signup(ctx.app, ctx.sql, { name: "Blocked Person" });
    await blocked.req("PATCH", "/me/profile", { primaryRoleId: T.role, industry: "it" });
    await me.req("POST", "/blocks", { targetType: "user", targetId: blocked.id, kind: "block" });

    const s = (await me.req("GET", "/me/suggestions")).body;
    const ids = s.people.map((p: any) => p.id);
    expect(ids[0]).toBe(owner.id); // worked at the same company
    expect(s.people[0].reason).toMatch(/Also worked at/);
    expect(ids).toContain(sameRole.id);
    expect(ids).not.toContain(blocked.id);
    expect(ids).not.toContain(me.id);
    expect(s.companies[0]).toMatchObject({ id: companyId, reason: "You work or worked here" });

    await me.req("POST", "/follows", { targetType: "user", targetId: owner.id });
    expect((await me.req("GET", "/me/suggestions")).body.people.map((p: any) => p.id)).not.toContain(owner.id);
  });
});
