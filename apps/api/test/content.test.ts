import { TOPICS } from "../src/db/taxonomy.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, ids, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let topic: number;
let topic2: number;
beforeAll(async () => {
  ctx = await setup();
  topic = (await ctx.sql`SELECT id FROM topics WHERE name = 'Engineering'`)[0].id;
  topic2 = (await ctx.sql`SELECT id FROM topics WHERE name = 'Security'`)[0].id;
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const diary = (body: string, topicId = topic) => ({ body, topicId });

describe("Experience diaries (POST-01, POST-06, A5)", () => {
  it("are plain text, 500 characters, one topic, no links, verified email only", async () => {
    const u = await signup(ctx.app, ctx.sql);
    expect((await u.req("POST", "/posts", { body: "Hello" })).status).toBe(400);
    expect((await u.req("POST", "/posts", diary("x".repeat(501)))).status).toBe(400);
    for (const bad of ["see https://example.com", "visit www.foo.org now", "read my notes at mysite.com/x"]) {
      const r = await u.req("POST", "/posts", diary(bad));
      expect(r.status, bad).toBe(400);
      expect(r.body.error.message).toMatch(/links/);
    }
    expect((await u.req("POST", "/posts", diary("Learned Node.js streams and e.g. back-pressure today."))).status).toBe(201);
    const unverified = await signup(ctx.app, ctx.sql, { verify: false });
    expect((await unverified.req("POST", "/posts", diary("hi"))).status).toBe(403);
  });

  it("are limited to 2 a day, and a deleted diary still counts", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const first = await u.req("POST", "/posts", diary("one"));
    expect((await u.req("DELETE", `/posts/${first.body.id}`)).status).toBe(200);
    expect((await u.req("POST", "/posts", diary("two"))).status).toBe(201);
    const third = await u.req("POST", "/posts", diary("three"));
    expect(third.status).toBe(429);
    expect(third.body.error.message).toMatch(/2 times a day/);
    expect((await u.req("GET", "/me/post-quota")).body.diaries).toEqual({ used: 2, limit: 2 });
    // Yesterday's posts (India time) do not count.
    await ctx.sql`UPDATE posts SET published_at = published_at - interval '1 day' WHERE author_user_id = ${u.id}`;
    expect((await u.req("POST", "/posts", diary("new day"))).status).toBe(201);
  });

  it("can be edited for 15 minutes with an Edited marker, and deleted any time", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const other = await signup(ctx.app, ctx.sql);
    const p = (await u.req("POST", "/posts", diary("first draft"))).body;
    expect(p.canEdit).toBe(true);
    expect((await other.req("PATCH", `/posts/${p.id}`, { body: "hacked" })).status).toBe(403);
    const e = await u.req("PATCH", `/posts/${p.id}`, { body: "fixed typo" });
    expect(e.status).toBe(200);
    expect(e.body.body).toBe("fixed typo");
    expect(e.body.editedAt).toBeTruthy();
    await ctx.sql`UPDATE posts SET published_at = now() - interval '16 minutes' WHERE id = ${p.id}`;
    expect((await u.req("PATCH", `/posts/${p.id}`, { body: "too late" })).status).toBe(403);
    expect((await u.req("GET", `/posts/${p.id}`)).body.canEdit).toBe(false);
    expect((await u.req("DELETE", `/posts/${p.id}`)).status).toBe(200);
    expect((await other.req("GET", `/posts/${p.id}`)).status).toBe(404);
  });
});

describe("Achievements (EMP-04, POST-02)", () => {
  it("Share to feed on an education entry creates an achievement card", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const r = await u.req("POST", "/me/education", { institution: "IIT Madras", degree: "B.Tech", field: "CSE", startYear: 2018, endYear: 2022, shareToFeed: true, shareNote: "Proud!" });
    expect(r.status).toBe(201);
    expect(r.body.shared).toBe(true);
    const p = (await u.req("GET", `/posts/${r.body.postId}`)).body;
    expect(p).toMatchObject({ type: "achievement", body: "Proud!", achievement: { kind: "education", institution: "IIT Madras", selfDeclared: true } });
    const c = await u.req("POST", "/me/certifications", { name: "AWS SAA", issuer: "Amazon", issuedOn: "2024-05-01" });
    expect(c.body.shared).toBe(true); // Phase 3: certifications are always posted (Q5)
    // Achievements do not count toward the diary limit.
    expect((await u.req("GET", "/me/post-quota")).body.diaries.used).toBe(0);
    // Deleting the entry removes its card.
    await u.req("DELETE", `/me/education/${r.body.id}`);
    expect((await u.req("GET", `/posts/${r.body.postId}`)).status).toBe(404);
  });
});

describe("Company blogs (POST-04, POST-05)", () => {
  it("only Owners, Admins and Content Editors of a verified company can publish; drafts stay private", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "blogco.test");
    const editor = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, owner, companyId, "blogco.test", editor, "content_editor");
    const recruiter = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, owner, companyId, "blogco.test", recruiter, "recruiter");
    const outsider = await signup(ctx.app, ctx.sql);
    const blog = { title: "How we hire", body: "## Our process\n\n- Short call\n- Take-home\n\n[Jobs](https://blogco.test/jobs)", topicId: topic, coverUrl: "https://blogco.test/cover.png" };

    expect((await recruiter.req("POST", `/companies/${companyId}/blogs`, blog)).status).toBe(403);
    expect((await outsider.req("POST", `/companies/${companyId}/blogs`, blog)).status).toBe(403);
    expect((await editor.req("POST", `/companies/${companyId}/blogs`, { ...blog, coverUrl: "http://insecure.test/x.png" })).status).toBe(400);
    const draft = await editor.req("POST", `/companies/${companyId}/blogs`, blog);
    expect(draft.status).toBe(201);
    expect(draft.body).toMatchObject({ status: "draft", author: { type: "company", id: companyId }, writtenBy: { id: editor.id } });
    expect((await outsider.req("GET", `/posts/${draft.body.id}`)).status).toBe(404);
    expect((await owner.req("GET", `/companies/${companyId}/posts?drafts=true`)).body.items).toHaveLength(1);
    expect((await outsider.req("GET", `/companies/${companyId}/posts?drafts=true`)).status).toBe(403);
    // Drafts can be edited any time without an Edited marker.
    const ed = await owner.req("PATCH", `/posts/${draft.body.id}`, { title: "How we hire engineers" });
    expect(ed.body).toMatchObject({ title: "How we hire engineers", editedAt: null });
    const pub = await editor.req("POST", `/posts/${draft.body.id}/publish`);
    expect(pub.status).toBe(200);
    const seen = (await outsider.req("GET", `/posts/${draft.body.id}`)).body;
    expect(seen).toMatchObject({ status: "published", title: "How we hire engineers", author: { name: "BLOGCO" } });
    expect(seen.writtenBy).toBeUndefined();
    expect(seen.body).toContain("## Our process");
  });

  it("an unverified company can draft but not publish (COM-03)", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const c = await u.req("POST", "/companies", { name: "Unver", type: "company", industry: "it", sizeBand: "1-10", website: "https://unver.test", domain: "unver.test", yourTitle: "CEO", yourStartDate: "2020-01-01" });
    const blog = { title: "Hello world", body: "Text", topicId: topic };
    expect((await u.req("POST", `/companies/${c.body.id}/blogs`, blog)).status).toBe(201);
    expect((await u.req("POST", `/companies/${c.body.id}/blogs`, { ...blog, publish: true })).status).toBe(403);
  });

  it("a company can publish 2 feed posts a day (A5); job postings do not count", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "limitco.test");
    const { role, loc } = await ids(ctx.sql);
    const job = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(role, loc));
    await owner.req("POST", `/jobs/${job.body.id}/publish`);
    for (let i = 0; i < 2; i++) expect((await owner.req("POST", `/companies/${companyId}/blogs`, { title: `Post ${i}`, body: "x", topicId: topic, publish: true })).status).toBe(201);
    const draft = await owner.req("POST", `/companies/${companyId}/blogs`, { title: "Third", body: "x", topicId: topic });
    expect(draft.status).toBe(201);
    expect((await owner.req("POST", `/posts/${draft.body.id}/publish`)).status).toBe(429);
    expect((await owner.req("POST", `/companies/${companyId}/blogs`, { title: "Fourth", body: "x", topicId: topic, publish: true })).status).toBe(429);
    const q = (await owner.req("GET", "/me/post-quota")).body.companies.find((c: any) => c.companyId === companyId);
    expect(q).toMatchObject({ used: 2, limit: 2 });
  });
});

describe("Comments and likes (CMT-01, CMT-02, REA-01)", () => {
  it("threads two levels, notifies, edits for 15 minutes, and lets the post author remove comments", async () => {
    const author = await signup(ctx.app, ctx.sql, { name: "Author" });
    const a = await signup(ctx.app, ctx.sql, { name: "Alice" });
    const b = await signup(ctx.app, ctx.sql, { name: "Bob" });
    const post = (await author.req("POST", "/posts", diary("What makes a good code review?"))).body;

    const c1 = await a.req("POST", `/posts/${post.id}/comments`, { body: "Small diffs." });
    expect(c1.status).toBe(201);
    const r1 = await b.req("POST", `/posts/${post.id}/comments`, { body: "Agreed", parentId: c1.body.id });
    const r2 = await author.req("POST", `/posts/${post.id}/comments`, { body: "Reply to a reply", parentId: r1.body.id });
    expect((await a.req("POST", `/posts/${post.id}/comments`, { body: "x".repeat(1001) })).status).toBe(400);

    const tree = (await a.req("GET", `/posts/${post.id}/comments`)).body;
    expect(tree).toHaveLength(1);
    expect(tree[0].replies.map((r: any) => r.id)).toEqual([r1.body.id, r2.body.id]); // flattened to two levels
    expect((await author.req("GET", `/posts/${post.id}`)).body.commentCount).toBe(3);

    const types = async (u: any) => (await ctx.sql`SELECT type FROM notifications WHERE user_id = ${u.id} ORDER BY created_at`).map((n) => n.type);
    expect(await types(author)).toEqual(["post_commented", "post_commented"]);
    expect(await types(a)).toEqual(["comment_replied"]);
    expect(await types(b)).toEqual(["comment_replied"]);

    expect((await b.req("PATCH", `/comments/${c1.body.id}`, { body: "nope" })).status).toBe(403);
    expect((await a.req("PATCH", `/comments/${c1.body.id}`, { body: "Small, focused diffs." })).status).toBe(200);
    await ctx.sql`UPDATE comments SET created_at = now() - interval '16 minutes' WHERE id = ${c1.body.id}`;
    expect((await a.req("PATCH", `/comments/${c1.body.id}`, { body: "late" })).status).toBe(403);

    // Post author removes Bob's reply; Bob cannot remove Alice's comment.
    expect((await b.req("DELETE", `/comments/${c1.body.id}`)).status).toBe(403);
    expect((await author.req("DELETE", `/comments/${r1.body.id}`)).status).toBe(200);
    // Alice deletes her own top-level comment: it stays as a placeholder because a reply remains.
    expect((await a.req("DELETE", `/comments/${c1.body.id}`)).status).toBe(200);
    const after = (await b.req("GET", `/posts/${post.id}/comments`)).body;
    expect(after[0]).toMatchObject({ status: "deleted", body: null, author: null });
    expect(after[0].replies.map((r: any) => r.id)).toEqual([r2.body.id]);

    // Comments can be reported.
    expect((await a.req("POST", "/reports", { targetType: "comment", targetId: r2.body.id, reason: "spam" })).status).toBe(201);
  });

  it("allows one like per person, with a count, on posts and comments", async () => {
    const author = await signup(ctx.app, ctx.sql);
    const fan = await signup(ctx.app, ctx.sql, { name: "Fan" });
    const post = (await author.req("POST", "/posts", diary("Shipped my first PR"))).body;
    expect((await fan.req("PUT", `/likes/post/${post.id}`)).body).toEqual({ liked: true, likeCount: 1 });
    expect((await fan.req("PUT", `/likes/post/${post.id}`)).body).toEqual({ liked: true, likeCount: 1 });
    expect((await author.req("PUT", `/likes/post/${post.id}`)).body.likeCount).toBe(2);
    expect((await fan.req("GET", `/posts/${post.id}`)).body).toMatchObject({ likeCount: 2, viewerLiked: true });
    expect((await fan.req("DELETE", `/likes/post/${post.id}`)).body).toEqual({ liked: false, likeCount: 1 });
    const n = await ctx.sql`SELECT payload FROM notifications WHERE user_id = ${author.id} AND type = 'post_liked'`;
    expect(n).toHaveLength(1);
    expect(n[0].payload.text).toBe("Fan liked your post.");
    const c = await author.req("POST", `/posts/${post.id}/comments`, { body: "Thanks all" });
    expect((await fan.req("PUT", `/likes/comment/${c.body.id}`)).body.likeCount).toBe(1);
  });

  it("lets a company's posters comment as the company", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "talkco.test");
    const author = await signup(ctx.app, ctx.sql);
    const stranger = await signup(ctx.app, ctx.sql);
    const post = (await author.req("POST", "/posts", diary("Looking for mentors in Go"))).body;
    expect((await stranger.req("POST", `/posts/${post.id}/comments`, { body: "Hi", asCompanyId: companyId })).status).toBe(403);
    expect((await owner.req("POST", `/posts/${post.id}/comments`, { body: "We run a Go meetup!", asCompanyId: companyId })).status).toBe(201);
    const tree = (await author.req("GET", `/posts/${post.id}/comments`)).body;
    expect(tree[0].author).toMatchObject({ type: "company", id: companyId, name: "TALKCO" });
  });
});

describe("Feed (FEED-01, FEED-02, POST-05)", () => {
  it("Following is chronological from followed accounts with job cards; Explore filters by topic and industry", async () => {
    const reader = await signup(ctx.app, ctx.sql);
    const followed = await signup(ctx.app, ctx.sql, { name: "Followed" });
    const notFollowed = await signup(ctx.app, ctx.sql, { name: "Stranger" });
    await followed.req("PATCH", "/me/profile", { industry: "it" });
    await notFollowed.req("PATCH", "/me/profile", { industry: "marketing" });
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "feedco.test");
    const { role, loc } = await ids(ctx.sql);
    await reader.req("POST", "/follows", { targetType: "user", targetId: followed.id });
    await reader.req("POST", "/follows", { targetType: "company", targetId: companyId });

    const p1 = (await followed.req("POST", "/posts", diary("followed engineering post"))).body;
    const p2 = (await notFollowed.req("POST", "/posts", diary("stranger interview post", topic2))).body;
    const job = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(role, loc, { title: "Feed Engineer" }));
    await owner.req("POST", `/jobs/${job.body.id}/publish`);
    const blog = (await owner.req("POST", `/companies/${companyId}/blogs`, { title: "Company news", body: "We moved offices.", topicId: topic, publish: true })).body;
    const mine = (await reader.req("POST", "/posts", diary("my own post"))).body;

    const f = (await reader.req("GET", "/feed/following")).body;
    expect(f.items.map((i: any) => i.post?.id ?? i.job?.id)).toEqual([mine.id, blog.id, job.body.id, p1.id]);
    expect(f.items[2]).toMatchObject({ kind: "job", job: { title: "Feed Engineer", company: { id: companyId } } });
    expect(f.items[1].post.body).toBeUndefined(); // lists carry an excerpt, not the whole blog
    expect(f.items[1].post.excerpt).toBe("We moved offices.");

    // Paging with a cursor.
    const pg1 = (await reader.req("GET", "/feed/following?limit=2")).body;
    const pg2 = (await reader.req("GET", `/feed/following?limit=2&cursor=${pg1.nextCursor}`)).body;
    expect([...pg1.items, ...pg2.items].map((i: any) => i.post?.id ?? i.job?.id)).toEqual([mine.id, blog.id, job.body.id, p1.id]);

    const ex = (await reader.req("GET", "/feed/explore")).body.items.map((i: any) => i.post.id);
    expect(ex).toEqual(expect.arrayContaining([p1.id, p2.id, blog.id, mine.id]));
    expect(ex).not.toContain(job.body.id); // no job cards or anything else injected
    const byTopic = (await reader.req("GET", `/feed/explore?topicId=${topic2}`)).body.items.map((i: any) => i.post.id);
    expect(byTopic).toContain(p2.id);
    expect(byTopic).not.toContain(p1.id);
    const marketing = (await reader.req("GET", "/feed/explore?industry=marketing")).body.items.map((i: any) => i.post.id);
    expect(marketing).toContain(p2.id);
    expect(marketing).not.toContain(p1.id);

    // FEED-02: mute a topic. FOL-02: mute or block an account.
    await reader.req("PUT", `/me/topic-mutes/${topic2}`);
    expect((await reader.req("GET", "/feed/explore")).body.items.map((i: any) => i.post.id)).not.toContain(p2.id);
    await reader.req("DELETE", `/me/topic-mutes/${topic2}`);
    await reader.req("POST", "/blocks", { targetType: "user", targetId: notFollowed.id, kind: "mute" });
    expect((await reader.req("GET", "/feed/explore")).body.items.map((i: any) => i.post.id)).not.toContain(p2.id);
    // Someone who blocked you: you cannot see or comment on their posts.
    await followed.req("POST", "/blocks", { targetType: "user", targetId: reader.id, kind: "block" });
    expect((await reader.req("GET", "/feed/explore")).body.items.map((i: any) => i.post.id)).not.toContain(p1.id);
    expect((await reader.req("GET", `/posts/${p1.id}`)).status).toBe(404);
    expect((await reader.req("POST", `/posts/${p1.id}/comments`, { body: "hi" })).status).toBe(404);

    expect((await ctx.app.inject({ method: "GET", url: "/feed/following" })).statusCode).toBe(401);
  });
});

describe("Post search (SRCH-04) and moderation (MOD-01)", () => {
  it("finds posts by keyword and topic, and moderators can remove a reported post", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const p = (await u.req("POST", "/posts", diary("Kubernetes operators saved our on-call rotation"))).body;
    await u.req("POST", "/posts", diary("Interview tips for freshers", topic2));
    const r = (await ctx.app.inject({ method: "GET", url: "/posts/search?q=kubernetes" })).json();
    expect(r.items.map((i: any) => i.id)).toContain(p.id);
    const t = (await ctx.app.inject({ method: "GET", url: `/posts/search?topicId=${topic2}&q=freshers` })).json();
    expect(t.items.every((i: any) => i.topic.id === topic2)).toBe(true);

    const reporter = await signup(ctx.app, ctx.sql);
    const rep = await reporter.req("POST", "/reports", { targetType: "post", targetId: p.id, reason: "spam" });
    expect(rep.status).toBe(201);
    const mod = await signup(ctx.app, ctx.sql);
    await ctx.sql`UPDATE users SET platform_role = 'moderator' WHERE id = ${mod.id}`;
    const queue = (await mod.req("GET", "/admin/reports")).body.find((x: any) => x.id === rep.body.id);
    expect(queue).toMatchObject({ targetType: "post", postId: p.id });
    expect(queue.targetName).toMatch(/Kubernetes/);
    await mod.req("POST", `/admin/reports/${rep.body.id}/resolve`, { outcome: "actioned", suspendTarget: true, note: "Spam" });
    expect((await reporter.req("GET", `/posts/${p.id}`)).status).toBe(404);
    const [n] = await ctx.sql`SELECT payload FROM notifications WHERE user_id = ${u.id} AND type = 'moderation_outcome'`;
    expect(n.payload.text).toMatch(/removed/);
  });
});

describe("Automated text filters (MOD-02, MOD-04, R1-R3)", () => {
  it("block bad language in English and Hinglish, including disguised spellings, and log it", async () => {
    const u = await signup(ctx.app, ctx.sql);
    for (const bad of ["This sprint was fucking chaos", "my manager is a chutiya", "what the f u c k", "sh!t happens", "total b*tch move"]) {
      const r = await u.req("POST", "/posts", diary(bad));
      expect(r.status, bad).toBe(400);
      expect(r.body.error.message).toMatch(/offensive language/);
    }
    const [log] = await ctx.sql`SELECT after FROM audit_log WHERE action = 'content.filtered' AND actor_id = ${u.id} LIMIT 1`;
    expect(log.after).toMatchObject({ rule: "bad_language", kind: "diary" });
    // Ordinary words that contain swear words are fine.
    expect((await u.req("POST", "/posts", diary("Class on Scunthorpe, Dickens and an assessment on the Galaxy A55."))).status).toBe(201);
  });

  it("block phone numbers, email addresses and spam lures, but allow scam warnings", async () => {
    const u = await signup(ctx.app, ctx.sql);
    expect((await u.req("POST", "/posts", diary("Call me on +91 98765 43210 for referrals"))).body.error.message).toMatch(/phone number/);
    const post = (await u.req("POST", "/posts", diary("Looking for a Java role in Pune"))).body;
    expect((await u.req("POST", `/posts/${post.id}/comments`, { body: "Send your CV to hr at hr@acme.in" })).body.error.message).toMatch(/email address/);
    const spam = await u.req("POST", "/posts", diary("Earn Rs 50,000 per month from home! WhatsApp now, limited seats"));
    expect(spam.status).toBe(400);
    expect(spam.body.error.message).toMatch(/spam/);
    expect((await u.req("POST", "/posts", diary("THIS IS A VERY IMPORTANT ANNOUNCEMENT FOR ALL OF YOU PEOPLE"))).body.error.message).toMatch(/capital/);
    expect((await u.req("POST", "/posts", diary("Beware: a company asked me to pay a registration fee for a job offer. Never pay."))).status).toBe(201);
  });

  it("block the same diary twice in a week, also when editing", async () => {
    const u = await signup(ctx.app, ctx.sql);
    const p = (await u.req("POST", "/posts", diary("Paired with a senior on a tricky bug today."))).body;
    const again = await u.req("POST", "/posts", diary("paired with a senior on a tricky bug today!"));
    expect(again.status).toBe(400);
    expect(again.body.error.message).toMatch(/already posted/);
    // Editing a post to its own text is fine.
    expect((await u.req("PATCH", `/posts/${p.id}`, { body: "Paired with a senior on a tricky bug today." })).status).toBe(200);
    expect((await u.req("PATCH", `/posts/${p.id}`, { body: "Paired with a f**king senior" })).status).toBe(400);
  });

  it("apply to comments, with copy-paste comments limited and short ones allowed", async () => {
    const author = await signup(ctx.app, ctx.sql);
    const c = await signup(ctx.app, ctx.sql);
    const posts: string[] = [];
    for (const t of ["Post A about Kafka", "Post B about Redis"]) posts.push((await author.req("POST", "/posts", diary(t))).body.id);
    await ctx.sql`UPDATE posts SET published_at = published_at - interval '1 day' WHERE author_user_id = ${author.id}`;
    for (const t of ["Post C about Go", "Post D about Rust"]) posts.push((await author.req("POST", "/posts", diary(t))).body.id);
    expect((await c.req("POST", `/posts/${posts[0]}/comments`, { body: "Bakwas, you idiot bhenchod" })).status).toBe(400);
    expect((await c.req("POST", `/posts/${posts[0]}/comments`, { body: "DM me on 9876543210" })).status).toBe(400);
    for (const id of posts) expect((await c.req("POST", `/posts/${id}/comments`, { body: "Congratulations!" })).status).toBe(201);
    const pasted = "Great post, check out my profile for career tips";
    for (const id of posts.slice(0, 3)) expect((await c.req("POST", `/posts/${id}/comments`, { body: pasted })).status).toBe(201);
    const fourth = await c.req("POST", `/posts/${posts[3]}/comments`, { body: pasted });
    expect(fourth.status).toBe(400);
    expect(fourth.body.error.message).toMatch(/same comment/);
  });

  it("apply to company blogs, where links and emails are allowed", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "filterco.test");
    const ok = await owner.req("POST", `/companies/${companyId}/blogs`, { title: "Hiring", body: "Read [our post](https://filterco.test/blog) or write to jobs@filterco.test", topicId: topic, publish: true });
    expect(ok.status).toBe(201);
    const bad = await owner.req("POST", `/companies/${companyId}/blogs`, { title: "Shitty week", body: "x", topicId: topic, publish: false });
    expect(bad.status).toBe(400);
  });
});

describe("Posting topics are about the industry only (17 Dec)", () => {
  it("every active topic has an industry; retired general topics cannot be used", async () => {
    const tax = (await ctx.app.inject({ method: "GET", url: "/taxonomy" })).json();
    // Every topic in the list reaches the database under its own industry: a name used twice would be dropped silently.
    for (const [industry, names] of Object.entries(TOPICS)) {
      expect(tax.topics.filter((t: any) => t.industry === industry).map((t: any) => t.name)).toEqual(expect.arrayContaining(names));
    }
    expect(tax.topics.every((t: any) => typeof t.industry === "string" && t.industry.length > 0)).toBe(true);
    expect(tax.topics.map((t: any) => t.name)).not.toContain("Career growth");

    const [old] = await ctx.sql`INSERT INTO topics (name, active) VALUES ('Career growth', false) RETURNING id`;
    const u = await signup(ctx.app, ctx.sql);
    const r = await u.req("POST", "/posts", diary("Some thoughts on my career", old.id));
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/industry/);
    // A diary already on a retired topic has to move to an industry topic when its topic is changed.
    const ok = (await u.req("POST", "/posts", diary("Moving our CI to GitHub Actions"))).body;
    expect((await u.req("PATCH", `/posts/${ok.id}`, { topicId: old.id })).status).toBe(400);
    expect((await u.req("PATCH", `/posts/${ok.id}`, { topicId: topic2 })).status).toBe(200);
    // The database refuses an active topic without an industry.
    await expect(ctx.sql`UPDATE topics SET active = true WHERE id = ${old.id}`).rejects.toThrow(/topics_active_need_industry/);
  });

  it("admins can only add topics with an industry", async () => {
    const admin = await signup(ctx.app, ctx.sql);
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    const none = await admin.req("POST", "/admin/taxonomy/topics", { name: "Life lessons" });
    expect(none.status).toBe(400);
    expect(none.body.error.message).toMatch(/industry/);
    const added = await admin.req("POST", "/admin/taxonomy/topics", { name: "Test-only topic", industry: "it" });
    expect(added.status).toBe(201);
    expect((await admin.req("PATCH", `/admin/taxonomy/topics/${added.body.id}`, { industry: null })).status).toBe(400);
    expect((await admin.req("PATCH", `/admin/taxonomy/topics/${added.body.id}`, { active: false, industry: null })).status).toBe(200);
  });
});
