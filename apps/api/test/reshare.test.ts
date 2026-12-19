import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let topic: number;
beforeAll(async () => {
  ctx = await setup();
  topic = (await ctx.sql`SELECT id FROM topics WHERE name = 'Engineering'`)[0].id;
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const diary = (body: string) => ({ body, topicId: topic });

describe("Reshares (17 Dec): reshare others' posts, within the 2 posts a day", () => {
  it("puts the original on my profile and followers' feed, with an optional note, and notifies the author", async () => {
    const author = await signup(ctx.app, ctx.sql, { name: "Author" });
    const sharer = await signup(ctx.app, ctx.sql, { name: "Sharer" });
    const follower = await signup(ctx.app, ctx.sql);
    await follower.req("POST", "/follows", { targetType: "user", targetId: sharer.id });
    const orig = (await author.req("POST", "/posts", diary("How we cut build times in half"))).body;
    expect(orig.canReshare).toBe(false); // not your own post
    expect((await sharer.req("GET", `/posts/${orig.id}`)).body.canReshare).toBe(true);

    const r = await sharer.req("POST", `/posts/${orig.id}/reshare`, { body: "Worth a read for any platform team" });
    expect(r.status).toBe(201);
    expect(r.body.type).toBe("reshare");
    expect(r.body.body).toBe("Worth a read for any platform team");
    expect(r.body.reshareOf.id).toBe(orig.id);
    expect(r.body.reshareOf.author.name).toBe("Author");
    expect(r.body.canReshare).toBe(false);

    const profile = (await follower.req("GET", `/users/${sharer.id}/posts`)).body.items;
    expect(profile.map((p: any) => p.id)).toContain(r.body.id);
    const feed = (await follower.req("GET", "/feed/following")).body.items;
    expect(feed.find((i: any) => i.post?.id === r.body.id)?.post.reshareOf.id).toBe(orig.id);
    // Reshares show in Explore and search too (Ritwick, 17 Dec), and match the original's topic and text.
    const explore = (await follower.req("GET", "/feed/explore?limit=50")).body.items;
    expect(explore.some((i: any) => i.post.id === r.body.id)).toBe(true);
    const byTopic = (await follower.req("GET", `/feed/explore?limit=50&topicId=${topic}`)).body.items;
    expect(byTopic.some((i: any) => i.post.id === r.body.id)).toBe(true);
    const byNote = (await follower.req("GET", "/posts/search?q=platform")).body.items;
    expect(byNote.some((p: any) => p.id === r.body.id)).toBe(true);
    const byOriginal = (await follower.req("GET", "/posts/search?q=build%20times")).body.items.map((p: any) => p.id);
    expect(byOriginal).toEqual(expect.arrayContaining([orig.id, r.body.id]));

    const o = (await author.req("GET", `/posts/${orig.id}`)).body;
    expect(o.reshareCount).toBe(1);
    expect((await sharer.req("GET", `/posts/${orig.id}`)).body.viewerReshared).toBe(true);
    const notes = (await author.req("GET", "/notifications")).body;
    expect(JSON.stringify(notes)).toMatch(/Sharer reshared your post/);

    // A note is optional; resharing the same post twice is not allowed; your own post can't be reshared.
    expect((await sharer.req("POST", `/posts/${orig.id}/reshare`, {})).status).toBe(400);
    expect((await author.req("POST", `/posts/${orig.id}/reshare`, {})).status).toBe(400);
    const plain = await follower.req("POST", `/posts/${orig.id}/reshare`, {});
    expect(plain.status).toBe(201);
    expect(plain.body.body).toBe("");
    // Resharing a reshare shares the original.
    const third = await signup(ctx.app, ctx.sql);
    const viaReshare = await third.req("POST", `/posts/${r.body.id}/reshare`, {});
    expect(viaReshare.body.reshareOf.id).toBe(orig.id);
  });

  it("counts toward the 2 posts a day, together with diaries", async () => {
    const author = await signup(ctx.app, ctx.sql);
    const u = await signup(ctx.app, ctx.sql);
    const a = (await author.req("POST", "/posts", diary("first idea"))).body;
    const b = (await author.req("POST", "/posts", diary("second idea"))).body;
    expect((await u.req("POST", "/posts", diary("my own diary"))).status).toBe(201);
    expect((await u.req("POST", `/posts/${a.id}/reshare`, {})).status).toBe(201);
    expect((await u.req("GET", "/me/post-quota")).body.diaries).toEqual({ used: 2, limit: 2 });
    const over = await u.req("POST", `/posts/${b.id}/reshare`, {});
    expect(over.status).toBe(429);
    expect(over.body.error.message).toMatch(/diaries and reshares together/);
    expect((await u.req("POST", "/posts", diary("one more"))).status).toBe(429);
    // A deleted reshare still counts for the day.
    const u2 = await signup(ctx.app, ctx.sql);
    const s = (await u2.req("POST", `/posts/${a.id}/reshare`, {})).body;
    await u2.req("DELETE", `/posts/${s.id}`);
    expect((await u2.req("GET", "/me/post-quota")).body.diaries.used).toBe(1);
  });

  it("follows the diary rules for the note, can reshare company posts, and disappears with the original", async () => {
    const author = await signup(ctx.app, ctx.sql);
    const u = await signup(ctx.app, ctx.sql);
    const orig = (await author.req("POST", "/posts", diary("Notes from the incident review"))).body;
    expect((await u.req("POST", `/posts/${orig.id}/reshare`, { body: "see https://example.com" })).status).toBe(400);
    expect((await u.req("POST", `/posts/${orig.id}/reshare`, { body: "x".repeat(501) })).status).toBe(400);

    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "resharco.test");
    const blog = (await owner.req("POST", `/companies/${companyId}/blogs`, { title: "Our stack", body: "We use Postgres.", topicId: topic, publish: true })).body;
    const rs = await u.req("POST", `/posts/${blog.id}/reshare`, { body: "Good write-up" });
    expect(rs.status).toBe(201);
    expect(rs.body.reshareOf.author.type).toBe("company");
    // Drafts can't be reshared.
    const draft = (await owner.req("POST", `/companies/${companyId}/blogs`, { title: "Draft post", body: "wip", topicId: topic })).body;
    expect((await u.req("POST", `/posts/${draft.id}/reshare`, {})).status).toBe(404);

    // Edit the note within 15 minutes.
    const e = await u.req("PATCH", `/posts/${rs.body.id}`, { body: "Great write-up" });
    expect(e.status).toBe(200);
    expect(e.body.body).toBe("Great write-up");

    // When the original is deleted, the reshare leaves profiles and feeds.
    await owner.req("DELETE", `/posts/${blog.id}`);
    const list = (await author.req("GET", `/users/${u.id}/posts`)).body.items;
    expect(list.some((p: any) => p.id === rs.body.id)).toBe(false);
    const direct = await author.req("GET", `/posts/${rs.body.id}`);
    expect(direct.body.reshareOf).toBeNull();

    // Blocks apply to the original: someone the author blocked can't reshare or see reshares of it.
    const blocked = await signup(ctx.app, ctx.sql);
    await author.req("POST", "/blocks", { targetType: "user", targetId: blocked.id, kind: "block" });
    expect((await blocked.req("POST", `/posts/${orig.id}/reshare`, {})).status).toBe(404);
    const s2 = (await u.req("POST", `/posts/${orig.id}/reshare`, {})).body;
    expect(s2.id).toBeTruthy();
    const seen = (await blocked.req("GET", `/users/${u.id}/posts`)).body.items;
    expect(seen.some((p: any) => p.id === s2.id)).toBe(false);
  });
});
