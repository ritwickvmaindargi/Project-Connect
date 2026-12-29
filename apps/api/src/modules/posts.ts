import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AchievementUpdateSchema, BlogSchema, BlogUpdateSchema, CommentCreateSchema, CommentUpdateSchema, DiaryCreateSchema, DiaryUpdateSchema,
  FeedQuerySchema, LIMITS, PostSearchSchema, ReshareSchema, TeamPhotoSchema, TeamPhotoUpdateSchema, diaryLinkProblem,
} from "@connect/shared";
import type { Db } from "../db/index.js";
import { requireUser, requireVerified } from "../lib/auth.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { requireCompanyRole } from "../lib/company.js";
import { companyStaff, notify } from "../lib/notify.js";
import {
  assertCleanText, assertNoPersonalVideo, assertCompanyQuota, assertDiaryQuota, assertNotDuplicateComment, assertNotDuplicateDiary, companyPostsToday, diariesToday, isCompanyPoster, postFrom, requireCompanyPoster, shapePosts,
  visibleTo, withinEditWindow,
} from "../lib/posts.js";
import { emailOffTopic } from "../lib/report-email.js";
import { googleListedPost } from "../lib/google.js";
import { doc, params, parse } from "../lib/validate.js";
import { attachBlogImages } from "./media.js";

const tags = ["posts"];
const LikeParams = z.object({ targetType: z.enum(["post", "comment"]), targetId: z.string().uuid() });

const encodeCursor = (ts: Date, id: string) => Buffer.from(`${ts.toISOString()}|${id}`).toString("base64url");
function decodeCursor(c?: string): { ts: Date; id: string } | null {
  if (!c) return null;
  const [ts, id] = Buffer.from(c, "base64url").toString().split("|");
  const d = new Date(ts);
  if (isNaN(d.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? "")) throw badRequest("Invalid cursor");
  return { ts: d, id };
}

async function checkTopic(db: Db, topicId: number) {
  // Posting topics are industry topics only (17 Dec). Retired general topics are inactive and have no industry.
  const [t] = await db`SELECT 1 FROM topics WHERE id = ${topicId} AND active AND industry IS NOT NULL`;
  if (!t) throw badRequest("Choose a topic about your industry", [{ field: "topicId", message: "Choose a topic about your industry" }]);
}
function checkDiaryText(body: string) {
  const p = diaryLinkProblem(body);
  if (p) throw badRequest(p, [{ field: "body", message: p }]);
}

async function loadPost(db: Db, id: string) {
  const [p] = await db`SELECT * FROM posts WHERE id = ${id}`;
  if (!p) throw notFound("Post");
  return p;
}
/** May this user edit or delete the post (its author, or a posting member of the company for company posts)? */
async function ownsPost(db: Db, userId: string, p: any) {
  return p.author_company_id ? isCompanyPoster(db, userId, p.author_company_id) : p.author_user_id === userId;
}

/** Has the post's author (a person) blocked this viewer? Company posts have no personal block. */
async function blockedByAuthor(db: Db, p: any, viewerId: string | null) {
  if (!viewerId || p.author_company_id) return false;
  const [b] = await db`SELECT 1 FROM blocks WHERE blocker_user_id = ${p.author_user_id} AND blocked_type = 'user' AND blocked_id = ${viewerId} AND kind = 'block'`;
  return !!b;
}

export default async function postRoutes(app: FastifyInstance) {
  const db = app.db;
  /** FROM clause of verified current employees of a company (POST-03 tagging rule), aliased `ep`. */
  const currentStaff = (companyId: string) => db`employment_entries e JOIN users tu ON tu.id = e.user_id JOIN employee_profiles ep ON ep.user_id = e.user_id
    WHERE e.company_id = ${companyId} AND e.status = 'verified' AND e.is_current AND e.exit_status NOT IN ('verified','not_verified') AND tu.status = 'active' AND tu.platform_role = 'user'`;
  const postLimit = { rateLimit: { max: 30, timeWindow: "1 hour" } }; // MOD-04, on top of the daily limits

  // ---- Tagging in your own posts (17 Dec, Ritwick) ---------------------------------------------
  // You can tag your company (where you have a verified current job), your verified colleagues (verified current
  // staff of that company) and people who follow you. Nobody who has blocked you, or whom you blocked.
  const myVerifiedJobs = (userId: string) => db`SELECT e1.company_id FROM employment_entries e1 WHERE e1.user_id = ${userId}
    AND e1.status = 'verified' AND e1.is_current AND e1.exit_status NOT IN ('verified','not_verified')`;
  const taggablePeople = (userId: string) => db`
    SELECT ep.user_id AS id, ep.name, ep.headline, ep.avatar_url AS "avatarUrl",
      bool_or(s.src = 'colleague') AS colleague, bool_or(s.src = 'follower') AS follower
    FROM (
      SELECT e2.user_id, 'colleague'::text AS src FROM employment_entries e2
        WHERE e2.company_id IN (${myVerifiedJobs(userId)}) AND e2.status = 'verified' AND e2.is_current AND e2.exit_status NOT IN ('verified','not_verified')
      UNION ALL
      SELECT f.follower_user_id, 'follower'::text FROM follows f WHERE f.target_type = 'user' AND f.target_id = ${userId}
    ) s JOIN users tu ON tu.id = s.user_id AND tu.status = 'active' AND tu.platform_role = 'user' JOIN employee_profiles ep ON ep.user_id = s.user_id
    WHERE s.user_id <> ${userId}
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.kind = 'block' AND b.blocked_type = 'user'
        AND ((b.blocker_user_id = ${userId} AND b.blocked_id = s.user_id) OR (b.blocker_user_id = s.user_id AND b.blocked_id = ${userId})))
    GROUP BY ep.user_id, ep.name, ep.headline, ep.avatar_url`;
  const taggableCompanies = (userId: string) => db`SELECT c.id, c.name, c.logo_url AS "logoUrl" FROM companies c
    WHERE c.id IN (${myVerifiedJobs(userId)}) AND c.status <> 'suspended' ORDER BY c.name`;

  app.get("/me/taggable", { schema: doc({ tags, summary: "Who I can tag in my posts: my company, verified colleagues and my followers" }) }, async (req) => {
    const u = requireVerified(req);
    const { q } = parse(z.object({ q: z.string().trim().max(100).default("") }), req.query);
    const people = await db`SELECT * FROM (${taggablePeople(u.id)}) t
      ${q ? db`WHERE t.name ILIKE ${"%" + q.replace(/[%_\\]/g, "") + "%"}` : db``} ORDER BY t.colleague DESC, t.name LIMIT 50`;
    return { companies: await taggableCompanies(u.id), people };
  });

  /** Checks a diary's tags against the tagging rule; returns the tagged people and company. */
  async function checkDiaryTags(userId: string, userIds: string[], companyId: string | null | undefined) {
    const ids = [...new Set(userIds)].filter((x) => x !== userId);
    if (ids.length) {
      const ok = await db`SELECT id FROM (${taggablePeople(userId)}) t WHERE t.id = ANY(${ids}::uuid[])`;
      if (ok.length !== ids.length) throw badRequest("You can tag only your verified colleagues and people who follow you",
        [{ field: "taggedUserIds", message: "You can tag only your verified colleagues and people who follow you" }]);
    }
    let company: { id: string; name: string } | null = null;
    if (companyId) {
      [company] = await db<{ id: string; name: string }[]>`SELECT id, name FROM (${taggableCompanies(userId)}) c WHERE c.id = ${companyId}`;
      if (!company) throw badRequest("You can tag only a company where you have a verified current job",
        [{ field: "taggedCompanyId", message: "You can tag only a company where you have a verified current job" }]);
    }
    return { ids, company };
  }

  // ---- Diaries (POST-01) ------------------------------------------------------------------
  app.post("/posts", { schema: doc({ tags, summary: "Write an experience diary: plain text, 500 characters, one topic, 2 a day (POST-01, R4); text filters apply (R1)", body: DiaryCreateSchema }), config: postLimit }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(DiaryCreateSchema, req.body);
    checkDiaryText(b.body);
    await assertCleanText(db, u.id, [{ field: "body", text: b.body }], "diary");
    await checkTopic(db, b.topicId);
    const tagged = await checkDiaryTags(u.id, b.taggedUserIds, b.taggedCompanyId);
    const id = await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"diary:" + u.id}))`; // serialise the daily count
      await assertDiaryQuota(tx, u.id);
      await assertNotDuplicateDiary(tx, u.id, b.body);
      const [p] = await tx`INSERT INTO posts (type, author_user_id, body, topic_id, published_at) VALUES ('diary', ${u.id}, ${b.body}, ${b.topicId}, now()) RETURNING id`;
      if (tagged.ids.length || tagged.company) {
        const [me] = await tx`SELECT name FROM employee_profiles WHERE user_id = ${u.id}`;
        if (tagged.ids.length) {
          await tx`INSERT INTO post_tags ${tx(tagged.ids.map((user_id) => ({ post_id: p.id, user_id })))}`;
          await notify(tx, tagged.ids, "post_tagged", { text: `${me.name} tagged you in a post. You can remove the tag from the post.`, link: `/posts/${p.id}`, postId: p.id });
        }
        if (tagged.company) {
          await tx`INSERT INTO post_company_tags (post_id, company_id) VALUES (${p.id}, ${tagged.company.id})`;
          const admins = (await companyStaff(tx, tagged.company.id, "admin")).filter((x) => x !== u.id);
          await notify(tx, admins, "post_tagged", { text: `${me.name} tagged ${tagged.company.name} in a post. Owners and Admins can remove the tag.`, link: `/posts/${p.id}`, postId: p.id });
        }
      }
      return p.id as string;
    });
    reply.code(201);
    return (await shapePosts(db, [id], u.id, { full: true }))[0];
  });

  // ---- Reshares (17 Dec) -------------------------------------------------------------------
  // Reshare someone else's post to your profile and your followers' feeds, with an optional note.
  // A reshare is one of your 2 posts a day, the same as a diary.
  app.post("/posts/:id/reshare", { schema: doc({ tags, summary: "Reshare someone else's post with an optional note; counts toward your 2 posts a day", body: ReshareSchema }), config: postLimit }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(ReshareSchema, req.body ?? {});
    let orig = await loadPost(db, params(req.params));
    if (orig.type === "reshare") orig = await loadPost(db, orig.reshare_of); // resharing a reshare shares the original
    const [vis] = await db`SELECT p.id FROM ${postFrom(db)} WHERE p.id = ${orig.id} AND ${visibleTo(db, u.id, { includeMutes: false })}`;
    if (!vis) throw notFound("Post");
    if (!orig.author_company_id && orig.author_user_id === u.id) throw badRequest("You can't reshare your own post");
    if (b.body) {
      checkDiaryText(b.body);
      await assertCleanText(db, u.id, [{ field: "body", text: b.body }], "diary");
    }
    const id = await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"diary:" + u.id}))`; // same daily count as diaries
      const [dup] = await tx`SELECT 1 FROM posts WHERE type = 'reshare' AND author_user_id = ${u.id} AND reshare_of = ${orig.id} AND status = 'published'`;
      if (dup) throw badRequest("You already reshared this post");
      await assertDiaryQuota(tx, u.id);
      const [p] = await tx`INSERT INTO posts (type, author_user_id, body, reshare_of, published_at) VALUES ('reshare', ${u.id}, ${b.body}, ${orig.id}, now()) RETURNING id`;
      return p.id as string;
    });
    if (!orig.author_company_id) {
      const [me] = await db`SELECT name FROM employee_profiles WHERE user_id = ${u.id}`;
      await notify(db, [orig.author_user_id], "post_reshared", { text: `${me.name} reshared your post.`, link: `/posts/${id}` });
    }
    reply.code(201);
    return (await shapePosts(db, [id], u.id, { full: true }))[0];
  });

  app.get("/me/post-quota", { schema: doc({ tags, summary: "Posts left today (diaries and reshares together), and posts left today for each company I can post for" }) }, async (req) => {
    const u = requireUser(req);
    const cos = await db`SELECT m.company_id, c.name, c.verification_status FROM company_members m JOIN companies c ON c.id = m.company_id
                         WHERE m.user_id = ${u.id} AND m.role IN ('owner','admin','content_editor')`;
    return {
      diaries: { used: await diariesToday(db, u.id), limit: LIMITS.dailyDiaries },
      companies: await Promise.all(cos.map(async (c) => ({
        companyId: c.company_id, name: c.name, verified: c.verification_status === "verified",
        used: await companyPostsToday(db, c.company_id), limit: LIMITS.dailyCompanyPosts,
      }))),
    };
  });

  // ---- Company blogs (POST-04, POST-05) ------------------------------------------------------
  app.post("/companies/:id/blogs", { schema: doc({ tags, summary: "Create a company blog as a draft, or publish it straight away (POST-04)", body: BlogSchema }), config: postLimit }, async (req, reply) => {
    const u = requireVerified(req);
    const companyId = params(req.params);
    const b = parse(BlogSchema, req.body);
    await requireCompanyPoster(db, u, companyId, { allowUnverified: !b.publish });
    await assertCleanText(db, u.id, [{ field: "title", text: b.title }, { field: "body", text: b.body }], "blog");
    await checkTopic(db, b.topicId);
    const id = await db.begin(async (tx) => {
      if (b.publish) {
        await tx`SELECT pg_advisory_xact_lock(hashtext(${"company-posts:" + companyId}))`;
        await assertCompanyQuota(tx, companyId);
      }
      const [p] = await tx`INSERT INTO posts (type, author_user_id, author_company_id, title, body, topic_id, cover_url, status, published_at)
        VALUES ('blog', ${u.id}, ${companyId}, ${b.title}, ${b.body}, ${b.topicId}, ${b.coverUrl ?? null}, ${b.publish ? "published" : "draft"}, ${b.publish ? new Date() : null})
        RETURNING id`;
      await attachBlogImages(tx, companyId, b.coverUrl, b.body);
      return p.id as string;
    });
    reply.code(201);
    return (await shapePosts(db, [id], u.id, { full: true }))[0];
  });

  app.post("/posts/:id/publish", { schema: doc({ tags, summary: "Publish a blog draft (counts toward the company's 2 posts a day)" }) }, async (req) => {
    const u = requireVerified(req);
    const p = await loadPost(db, params(req.params));
    if (p.type !== "blog" || p.status !== "draft") throw badRequest("Only blog drafts can be published");
    await requireCompanyPoster(db, u, p.author_company_id);
    await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"company-posts:" + p.author_company_id}))`;
      await assertCompanyQuota(tx, p.author_company_id);
      await tx`UPDATE posts SET status = 'published', published_at = now(), updated_at = now() WHERE id = ${p.id}`;
    });
    return (await shapePosts(db, [p.id], u.id, { full: true }))[0];
  });

  // ---- Edit and delete (POST-06) --------------------------------------------------------------
  app.patch("/posts/:id", { schema: doc({ tags, summary: "Edit a post within 15 minutes of publishing (drafts any time); shows an Edited marker (POST-06)" }) }, async (req) => {
    const u = requireVerified(req);
    const p = await loadPost(db, params(req.params));
    if (!(await ownsPost(db, u.id, p))) throw forbidden();
    if (p.status === "deleted" || p.status === "removed") throw notFound("Post");
    if (p.status === "published" && !withinEditWindow(p.published_at)) throw forbidden(`Posts can only be edited for ${LIMITS.editWindowMinutes} minutes after publishing`);
    const fields: Record<string, unknown> = {};
    if (p.type === "diary") {
      const b = parse(DiaryUpdateSchema, req.body);
      if (b.body !== undefined) {
        checkDiaryText(b.body);
        await assertCleanText(db, u.id, [{ field: "body", text: b.body }], "diary");
        await assertNotDuplicateDiary(db, u.id, b.body, p.id);
        fields.body = b.body;
      }
      if (b.topicId !== undefined) { await checkTopic(db, b.topicId); fields.topic_id = b.topicId; }
    } else if (p.type === "reshare") {
      const body = parse(ReshareSchema, req.body).body;
      if (body) { checkDiaryText(body); await assertCleanText(db, u.id, [{ field: "body", text: body }], "diary"); }
      fields.body = body;
    } else if (p.type === "achievement") {
      fields.body = parse(AchievementUpdateSchema, req.body).body;
      assertNoPersonalVideo([{ field: "body", text: fields.body as string }]);
      await assertCleanText(db, u.id, [{ field: "body", text: fields.body as string }], "achievement");
    } else if (p.type === "team_photo") {
      await requireCompanyPoster(db, u, p.author_company_id);
      fields.body = parse(TeamPhotoUpdateSchema, req.body).caption;
      await assertCleanText(db, u.id, [{ field: "caption", text: fields.body as string }], "caption");
    } else {
      await requireCompanyPoster(db, u, p.author_company_id, { allowUnverified: p.status === "draft" });
      const b = parse(BlogUpdateSchema, req.body);
      await assertCleanText(db, u.id, [{ field: "title", text: b.title }, { field: "body", text: b.body }], "blog");
      if (b.title !== undefined) fields.title = b.title;
      if (b.body !== undefined) fields.body = b.body;
      if (b.topicId !== undefined) { await checkTopic(db, b.topicId); fields.topic_id = b.topicId; }
      if (b.coverUrl !== undefined) fields.cover_url = b.coverUrl;
      await attachBlogImages(db, p.author_company_id, b.coverUrl, b.body);
    }
    // Q4: a new topic starts with a clean slate; flags given for the old topic no longer count.
    if (fields.topic_id !== undefined && fields.topic_id !== p.topic_id) { fields.off_topic_at = null; fields.off_topic_cleared_at = null; }
    if (Object.keys(fields).length) {
      await db`UPDATE posts SET ${db(fields as any)}, updated_at = now() ${p.status === "published" ? db`, edited_at = now()` : db``} WHERE id = ${p.id}`;
    }
    return (await shapePosts(db, [p.id], u.id, { full: true }))[0];
  });

  app.delete("/posts/:id", { schema: doc({ tags, summary: "Delete a post (any time). It still counts toward today's limit." }) }, async (req) => {
    const u = requireUser(req);
    const p = await loadPost(db, params(req.params));
    if (!(await ownsPost(db, u.id, p))) throw forbidden();
    if (p.status === "deleted" || p.status === "removed") return { ok: true };
    await db`UPDATE posts SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE id = ${p.id}`;
    return { ok: true };
  });

  // ---- Read -------------------------------------------------------------------------------
  app.get("/posts/:id", { schema: doc({ tags, summary: "A post with its like and comment counts. Drafts only for the company's posters.", auth: false }) }, async (req) => {
    const viewer = req.user?.id ?? null;
    const p = await loadPost(db, params(req.params));
    if (p.status === "deleted" || p.status === "removed") throw notFound("Post");
    if (p.status === "draft" && !(await isCompanyPoster(db, viewer, p.author_company_id))) throw notFound("Post");
    const [active] = await db`SELECT 1 FROM users u LEFT JOIN companies c ON c.id = ${p.author_company_id}
                              WHERE u.id = ${p.author_user_id} AND u.status = 'active' AND (c.status = 'active' OR (c.id IS NULL AND u.platform_role = 'user'))`;
    if (!active || (await blockedByAuthor(db, p, viewer))) throw notFound("Post");
    const listed = await db`SELECT 1 FROM posts p WHERE p.id = ${p.id} AND ${googleListedPost(db)}`;
    return { ...(await shapePosts(db, [p.id], viewer, { full: true }))[0], googleListed: listed.length > 0 };
  });

  app.get("/users/:id/posts", { schema: doc({ tags, summary: "A person's diaries, achievements and reshares, newest first", query: FeedQuerySchema, auth: false }) }, async (req) => {
    const userId = params(req.params);
    const q = parse(FeedQuerySchema, req.query);
    const viewer = req.user?.id ?? null;
    const cur = decodeCursor(q.cursor);
    const rows = await db`SELECT p.id, p.published_at FROM ${postFrom(db)}
      WHERE p.author_user_id = ${userId} AND p.author_company_id IS NULL AND ${visibleTo(db, viewer, { includeMutes: false })}
      ${cur ? db`AND (p.published_at, p.id) < (${cur.ts}, ${cur.id})` : db``}
      ORDER BY p.published_at DESC, p.id DESC LIMIT ${q.limit}`;
    return page(rows, q.limit, viewer);
  });

  app.get("/companies/:id/posts", { schema: doc({ tags, summary: "A company's published posts; add drafts=true for its posters", auth: false }) }, async (req) => {
    const companyId = params(req.params);
    const q = parse(FeedQuerySchema.extend({ drafts: z.enum(["true", "false"]).optional() }), req.query);
    const viewer = req.user?.id ?? null;
    if (q.drafts === "true") {
      if (!(await isCompanyPoster(db, viewer, companyId))) throw forbidden();
      const rows = await db`SELECT id FROM posts WHERE author_company_id = ${companyId} AND status = 'draft' ORDER BY updated_at DESC LIMIT 100`;
      return { items: await shapePosts(db, rows.map((r) => r.id), viewer), nextCursor: null };
    }
    const cur = decodeCursor(q.cursor);
    const rows = await db`SELECT p.id, p.published_at FROM ${postFrom(db)}
      WHERE p.author_company_id = ${companyId} AND ${visibleTo(db, viewer, { includeMutes: false })}
      ${cur ? db`AND (p.published_at, p.id) < (${cur.ts}, ${cur.id})` : db``}
      ORDER BY p.published_at DESC, p.id DESC LIMIT ${q.limit}`;
    return page(rows, q.limit, viewer);
  });

  async function page(rows: any[], limit: number, viewer: string | null) {
    const items = await shapePosts(db, rows.map((r) => r.id), viewer);
    const last = rows[rows.length - 1];
    return { items, nextCursor: rows.length === limit && last ? encodeCursor(last.published_at, last.id) : null };
  }

  // ---- Feed (FEED-01, FEED-02, POST-05 job cards) ---------------------------------------------
  app.get("/feed/following", { schema: doc({ tags: ["feed"], summary: "Chronological posts from people and companies I follow, plus job cards from followed companies", query: FeedQuerySchema }) }, async (req) => {
    const u = requireUser(req);
    const q = parse(FeedQuerySchema, req.query);
    const cur = decodeCursor(q.cursor);
    const after = () => (cur ? db`AND (ts, id_) < (${cur.ts}, ${cur.id})` : db``);
    const posts = await db`
      SELECT * FROM (SELECT p.id AS id_, p.published_at AS ts FROM ${postFrom(db)}
        WHERE ${visibleTo(db, u.id)} AND (
          p.author_user_id = ${u.id} AND p.author_company_id IS NULL
          OR (p.author_company_id IS NULL AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_user_id = ${u.id} AND f.target_type = 'user' AND f.target_id = p.author_user_id))
          OR (p.author_company_id IS NOT NULL AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_user_id = ${u.id} AND f.target_type = 'company' AND f.target_id = p.author_company_id)))
      ) x WHERE true ${after()} ORDER BY ts DESC, id_ DESC LIMIT ${q.limit}`;
    // Job postings appear once, as a job card, when a followed company publishes them. Only open jobs are shown.
    const jobs = await db`
      SELECT * FROM (SELECT j.id AS id_, j.published_at AS ts FROM jobs j JOIN companies c ON c.id = j.company_id
        WHERE j.status = 'open' AND c.status = 'active'
          AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_user_id = ${u.id} AND f.target_type = 'company' AND f.target_id = j.company_id)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${u.id} AND b.blocked_type = 'company' AND b.blocked_id = j.company_id)
      ) x WHERE true ${after()} ORDER BY ts DESC, id_ DESC LIMIT ${q.limit}`;
    type Row = { kind: "post" | "job"; id_: string; ts: Date };
    const merged: Row[] = [...posts.map((r) => ({ kind: "post" as const, id_: r.id_ as string, ts: r.ts as Date })), ...jobs.map((r) => ({ kind: "job" as const, id_: r.id_ as string, ts: r.ts as Date }))]
      .sort((a, b) => b.ts.getTime() - a.ts.getTime() || (b.id_ > a.id_ ? 1 : -1))
      .slice(0, q.limit);
    const shaped = new Map((await shapePosts(db, merged.filter((m) => m.kind === "post").map((m) => m.id_), u.id)).map((p) => [p.id, p]));
    const jobIds = merged.filter((m) => m.kind === "job").map((m) => m.id_);
    const jobRows = jobIds.length ? await db`
      SELECT j.id, j.title, j.work_mode, j.employment_type, j.salary_min, j.salary_max, j.currency, j.pay_period, j.visa_sponsorship, j.published_at,
        c.id AS company_id, c.name AS company_name, c.verification_status, c.is_platform, j.employer_name,
        (SELECT array_agg(l.name ORDER BY l.name) FROM job_locations jl JOIN locations l ON l.id = jl.location_id WHERE jl.job_id = j.id) AS locations
      FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.id = ANY(${jobIds}::uuid[])` : [];
    const jobsById = new Map(jobRows.map((j) => [j.id, {
      id: j.id, title: j.title, workMode: j.work_mode, employmentType: j.employment_type, locations: j.locations ?? [],
      salary: { min: j.salary_min == null ? null : Number(j.salary_min), max: j.salary_max == null ? null : Number(j.salary_max), currency: j.currency, period: j.pay_period },
      visaSponsorship: j.visa_sponsorship, publishedAt: j.published_at,
      company: { id: j.company_id, name: j.company_name, verified: j.verification_status === "verified" },
      listedByPlatform: !!j.is_platform, employerName: j.is_platform ? j.employer_name : null,
    }]));
    const items = merged.map((m) => (m.kind === "post" ? { kind: "post", post: shaped.get(m.id_) } : { kind: "job", job: jobsById.get(m.id_) })).filter((i) => i.post || i.job);
    const last = merged[merged.length - 1];
    return { items, nextCursor: merged.length === q.limit && last ? encodeCursor(last.ts, last.id_) : null };
  });

  /**
   * Topic filter for Explore and search. Reshares (which have no topic of their own) are shown in Explore and search
   * (Ritwick, 17 Dec) and match the topic of the post they reshare.
   */
  const inTopic = (topicId: number) => db`AND (
    (p.topic_id = ${topicId} AND p.off_topic_at IS NULL)
    OR EXISTS (SELECT 1 FROM posts o WHERE o.id = p.reshare_of AND o.topic_id = ${topicId} AND o.off_topic_at IS NULL))`;

  app.get("/feed/explore", { schema: doc({ tags: ["feed"], summary: "Latest posts from everyone, filterable by industry and topic (FEED-01)", query: FeedQuerySchema }) }, async (req) => {
    const u = requireUser(req);
    const q = parse(FeedQuerySchema, req.query);
    const cur = decodeCursor(q.cursor);
    const rows = await db`SELECT p.id, p.published_at FROM ${postFrom(db)}
      WHERE ${visibleTo(db, u.id)}
      ${q.topicId ? inTopic(q.topicId) : db``}
      ${q.industry ? db`AND coalesce(co.industry, ap.industry) = ${q.industry}` : db``}
      ${cur ? db`AND (p.published_at, p.id) < (${cur.ts}, ${cur.id})` : db``}
      ORDER BY p.published_at DESC, p.id DESC LIMIT ${q.limit}`;
    const r = await page(rows, q.limit, u.id);
    return { items: r.items.map((post) => ({ kind: "post", post })), nextCursor: r.nextCursor };
  });

  // ---- Post search (SRCH-04) --------------------------------------------------------------------
  app.get("/posts/search", { schema: doc({ tags: ["search"], summary: "Search diaries, achievements, blogs and reshares by keyword and topic (SRCH-04); a reshare matches its note or the original", query: PostSearchSchema, auth: false }) }, async (req) => {
    const q = parse(PostSearchSchema, req.query);
    const viewer = req.user?.id ?? null;
    const rows = await db`SELECT p.id, count(*) OVER()::int AS total FROM ${postFrom(db)}
      WHERE ${visibleTo(db, viewer, { includeMutes: false })}
      ${q.q ? db`AND (p.search @@ websearch_to_tsquery('english', ${q.q})
        OR EXISTS (SELECT 1 FROM posts o WHERE o.id = p.reshare_of AND o.search @@ websearch_to_tsquery('english', ${q.q})))` : db``}
      ${q.topicId ? inTopic(q.topicId) : db``}
      ${q.type ? db`AND p.type = ${q.type}` : db``}
      ORDER BY ${q.q ? db`ts_rank(p.search, websearch_to_tsquery('english', ${q.q})) DESC,` : db``} p.published_at DESC
      LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;
    return { total: rows[0]?.total ?? 0, page: q.page, items: await shapePosts(db, rows.map((r) => r.id), viewer) };
  });

  // ---- Team photos (POST-03) -----------------------------------------------------------------------
  app.get("/companies/:id/taggable-people", { schema: doc({ tags, summary: "Verified current employees who can be tagged in a team photo" }) }, async (req) => {
    const u = requireVerified(req);
    const companyId = params(req.params);
    await requireCompanyPoster(db, u, companyId, { allowUnverified: true });
    const { q } = parse(z.object({ q: z.string().trim().max(100).default("") }), req.query);
    const rows = await db`SELECT DISTINCT ep.user_id AS id, ep.name, ep.headline, ep.avatar_url AS "avatarUrl" FROM ${currentStaff(companyId)}
      ${q ? db`AND ep.name ILIKE ${"%" + q.replace(/[%_\\]/g, "") + "%"}` : db``} ORDER BY ep.name LIMIT 50`;
    return rows;
  });

  app.post("/companies/:id/team-photos", { schema: doc({ tags, summary: "Post 1-10 team photos with a caption and up to 20 tagged employees (POST-03)", body: TeamPhotoSchema }), config: postLimit }, async (req, reply) => {
    const u = requireVerified(req);
    const companyId = params(req.params);
    const b = parse(TeamPhotoSchema, req.body);
    const { company } = await requireCompanyPoster(db, u, companyId);
    await assertCleanText(db, u.id, [{ field: "caption", text: b.caption }], "caption");
    const mediaIds = [...new Set(b.mediaIds)];
    const media = await db`SELECT id FROM media WHERE id = ANY(${mediaIds}::uuid[]) AND company_id = ${companyId} AND purpose = 'team_photo' AND NOT attached`;
    if (media.length !== mediaIds.length) throw badRequest("Upload the photos again: some were not found or are already used");
    const tagIds = [...new Set(b.taggedUserIds)];
    if (tagIds.length) {
      const ok = await db`SELECT DISTINCT ep.user_id FROM ${currentStaff(companyId)} AND ep.user_id = ANY(${tagIds}::uuid[])`;
      if (ok.length !== tagIds.length) throw badRequest(`Only verified current employees of ${company.name} can be tagged`, [{ field: "taggedUserIds", message: "Only verified current employees can be tagged" }]);
    }
    const id = await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"company-posts:" + companyId}))`;
      await assertCompanyQuota(tx, companyId);
      const [p] = await tx`INSERT INTO posts (type, author_user_id, author_company_id, body, published_at) VALUES ('team_photo', ${u.id}, ${companyId}, ${b.caption}, now()) RETURNING id`;
      await tx`INSERT INTO post_media ${tx(mediaIds.map((media_id, position) => ({ post_id: p.id, media_id, position })))}`;
      await tx`UPDATE media SET attached = true WHERE id = ANY(${mediaIds}::uuid[])`;
      if (tagIds.length) await tx`INSERT INTO post_tags ${tx(tagIds.map((user_id) => ({ post_id: p.id, user_id })))}`;
      await notify(tx, tagIds.filter((t) => t !== u.id), "photo_tagged", {
        text: `${company.name} tagged you in a team photo. You can remove the tag from the post.`, link: `/posts/${p.id}`, postId: p.id,
      });
      return p.id as string;
    });
    reply.code(201);
    return (await shapePosts(db, [id], u.id, { full: true }))[0];
  });

  app.delete("/posts/:id/company-tags/:companyId", { schema: doc({ tags, summary: "Remove a company's tag from a person's post (company Owner or Admin)" }) }, async (req) => {
    const u = requireVerified(req);
    const { id, companyId } = parse(z.object({ id: z.string().uuid(), companyId: z.string().uuid() }), req.params);
    await requireCompanyRole(db, u, companyId, "admin");
    const r = await db`UPDATE post_company_tags SET removed_at = now() WHERE post_id = ${id} AND company_id = ${companyId} AND removed_at IS NULL`;
    if (!r.count) throw notFound("Tag");
    return { ok: true };
  });

  app.delete("/posts/:id/tags/me", { schema: doc({ tags, summary: "Remove my tag from a post or team photo (tag consent)" }) }, async (req) => {
    const u = requireUser(req);
    const r = await db`UPDATE post_tags SET removed_at = now() WHERE post_id = ${params(req.params)} AND user_id = ${u.id} AND removed_at IS NULL`;
    if (!r.count) throw notFound("Tag");
    return { ok: true };
  });

  // ---- Off-topic flags (Q4) ----------------------------------------------------------------------
  app.put("/posts/:id/off-topic", { schema: doc({ tags, summary: "Flag a post as not about its topic. Enough flags take it out of that topic." }), config: { rateLimit: { max: 60, timeWindow: "1 hour" } } }, async (req) => {
    const u = requireVerified(req);
    const p = await visiblePost(params(req.params), u.id);
    if (p.topic_id == null) throw badRequest("Only posts with a topic can be flagged as off-topic");
    if (await ownsPost(db, u.id, p)) throw forbidden("You cannot flag your own post");
    const movedFrom = await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"flags:" + p.id}))`;
      await tx`INSERT INTO post_flags (post_id, user_id, topic_id) VALUES (${p.id}, ${u.id}, ${p.topic_id})
               ON CONFLICT (post_id, user_id) DO UPDATE SET topic_id = EXCLUDED.topic_id, created_at = now()`;
      const [c] = await tx`SELECT count(*)::int AS n FROM post_flags WHERE post_id = ${p.id} AND topic_id = ${p.topic_id}`;
      const [cur] = await tx`SELECT off_topic_at, off_topic_cleared_at FROM posts WHERE id = ${p.id}`;
      if (c.n >= LIMITS.offTopicFlagThreshold && !cur.off_topic_at && !cur.off_topic_cleared_at) {
        await tx`UPDATE posts SET off_topic_at = now() WHERE id = ${p.id}`;
        const [t] = await tx`SELECT name FROM topics WHERE id = ${p.topic_id}`;
        await notify(tx, [p.author_user_id], "post_off_topic", {
          text: `Readers said your post is not about ${t.name}. It no longer appears when people browse that topic. A moderator will review it.`, link: `/posts/${p.id}`, postId: p.id,
        });
        return t.name as string;
      }
      return null;
    });
    if (movedFrom) await emailOffTopic(db, p.id, movedFrom);
    return { ok: true };
  });
  app.delete("/posts/:id/off-topic", { schema: doc({ tags, summary: "Take back my off-topic flag" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"flags:" + id}))`;
      await tx`DELETE FROM post_flags WHERE post_id = ${id} AND user_id = ${u.id}`;
      const [p] = await tx`SELECT topic_id, off_topic_at, off_topic_cleared_at FROM posts WHERE id = ${id}`;
      if (p?.off_topic_at && !p.off_topic_cleared_at) {
        const [c] = await tx`SELECT count(*)::int AS n FROM post_flags WHERE post_id = ${id} AND topic_id = ${p.topic_id}`;
        if (c.n < LIMITS.offTopicFlagThreshold) await tx`UPDATE posts SET off_topic_at = NULL WHERE id = ${id}`;
      }
    });
    return { ok: true };
  });

  // ---- Muted topics (FEED-02) ---------------------------------------------------------------------
  app.get("/me/topic-mutes", { schema: doc({ tags: ["feed"], summary: "Topics I have muted" }) }, async (req) => {
    const u = requireUser(req);
    return db`SELECT t.id, t.name FROM topic_mutes m JOIN topics t ON t.id = m.topic_id WHERE m.user_id = ${u.id} ORDER BY t.name`;
  });
  app.put("/me/topic-mutes/:topicId", { schema: doc({ tags: ["feed"], summary: "Mute a topic" }) }, async (req) => {
    const u = requireUser(req);
    const { topicId } = parse(z.object({ topicId: z.coerce.number().int().positive() }), req.params);
    await checkTopic(db, topicId);
    await db`INSERT INTO topic_mutes (user_id, topic_id) VALUES (${u.id}, ${topicId}) ON CONFLICT DO NOTHING`;
    return { ok: true };
  });
  app.delete("/me/topic-mutes/:topicId", { schema: doc({ tags: ["feed"], summary: "Unmute a topic" }) }, async (req) => {
    const u = requireUser(req);
    const { topicId } = parse(z.object({ topicId: z.coerce.number().int().positive() }), req.params);
    await db`DELETE FROM topic_mutes WHERE user_id = ${u.id} AND topic_id = ${topicId}`;
    return { ok: true };
  });

  // ---- Comments (CMT-01, CMT-02) --------------------------------------------------------------------
  async function visiblePost(id: string, viewer: string | null) {
    const p = await loadPost(db, id);
    if (p.status !== "published" || (await blockedByAuthor(db, p, viewer))) throw notFound("Post");
    return p;
  }

  app.get("/posts/:id/comments", { schema: doc({ tags: ["comments"], summary: "Comments on a post, two levels deep, oldest first", auth: false }) }, async (req) => {
    const viewer = req.user?.id ?? null;
    const p = await visiblePost(params(req.params), viewer);
    const rows = await db`
      SELECT c.*, ap.name AS author_name, ap.headline AS author_headline, ap.avatar_url AS author_avatar, co.name AS company_name, co.verification_status, co.logo_url AS company_logo,
        (SELECT count(*)::int FROM reactions r WHERE r.target_type = 'comment' AND r.target_id = c.id) AS like_count,
        ${viewer ? db`EXISTS (SELECT 1 FROM reactions r WHERE r.target_type = 'comment' AND r.target_id = c.id AND r.user_id = ${viewer})` : db`false`} AS viewer_liked
      FROM comments c JOIN users u ON u.id = c.author_user_id JOIN employee_profiles ap ON ap.user_id = c.author_user_id
      LEFT JOIN companies co ON co.id = c.as_company_id
      WHERE c.post_id = ${p.id} AND u.status = 'active' AND (c.as_company_id IS NOT NULL OR u.platform_role = 'user')
      ${viewer ? db`AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${viewer} AND b.kind = 'block'
        AND ((c.as_company_id IS NULL AND b.blocked_type = 'user' AND b.blocked_id = c.author_user_id) OR (b.blocked_type = 'company' AND b.blocked_id = c.as_company_id)))` : db``}
      ORDER BY c.created_at`;
    const viewerOwnsPost = viewer ? await ownsPost(db, viewer, p) : false;
    const posterCos = new Set<string>();
    if (viewer) for (const r of await db`SELECT company_id FROM company_members WHERE user_id = ${viewer} AND role IN ('owner','admin','content_editor')`) posterCos.add(r.company_id);
    const shape = (c: any) => {
      const gone = c.status !== "active";
      const mine = c.as_company_id ? posterCos.has(c.as_company_id) : c.author_user_id === viewer;
      return {
        id: c.id, parentId: c.parent_id, status: c.status,
        body: gone ? null : c.body,
        author: gone ? null : c.as_company_id
          ? { type: "company", id: c.as_company_id, name: c.company_name, verified: c.verification_status === "verified", logoUrl: c.company_logo }
          : { type: "user", id: c.author_user_id, name: c.author_name, headline: c.author_headline, avatarUrl: c.author_avatar },
        createdAt: c.created_at, editedAt: c.edited_at, likeCount: c.like_count, viewerLiked: c.viewer_liked,
        canEdit: !gone && mine && withinEditWindow(c.created_at),
        canDelete: !gone && (mine || viewerOwnsPost),
        replies: [] as any[],
      };
    };
    const top = new Map<string, any>();
    for (const c of rows.filter((r) => !r.parent_id)) top.set(c.id, shape(c));
    for (const c of rows.filter((r) => r.parent_id)) {
      if (c.status !== "active") continue;
      top.get(c.parent_id)?.replies.push(shape(c));
    }
    // A deleted comment is kept as a placeholder only while it still has replies.
    return [...top.values()].filter((c) => c.status === "active" || c.replies.length);
  });

  app.post("/posts/:id/comments", { schema: doc({ tags: ["comments"], summary: "Comment as yourself or as a company you post for; up to 1,000 characters, two levels (CMT-01)", body: CommentCreateSchema }), config: { rateLimit: { max: 60, timeWindow: "1 hour" } } }, async (req, reply) => {
    const u = requireVerified(req);
    const p = await visiblePost(params(req.params), u.id);
    const b = parse(CommentCreateSchema, req.body);
    if (b.asCompanyId) await requireCompanyPoster(db, u, b.asCompanyId);
    else assertNoPersonalVideo([{ field: "body", text: b.body }]);
    await assertCleanText(db, u.id, [{ field: "body", text: b.body }], "comment");
    await assertNotDuplicateComment(db, u.id, p.id, b.body);
    let parentId: string | null = null;
    let parentAuthor: string | null = null;
    if (b.parentId) {
      const [parent] = await db`SELECT id, parent_id, author_user_id, status FROM comments WHERE id = ${b.parentId} AND post_id = ${p.id}`;
      if (!parent || parent.status !== "active") throw badRequest("The comment you are replying to is gone");
      // Two levels only: a reply to a reply joins the same thread under the top-level comment.
      parentId = parent.parent_id ?? parent.id;
      parentAuthor = parent.author_user_id;
    }
    const [c] = await db`INSERT INTO comments (post_id, parent_id, author_user_id, as_company_id, body)
      VALUES (${p.id}, ${parentId}, ${u.id}, ${b.asCompanyId ?? null}, ${b.body}) RETURNING id`;
    const [me] = await db`SELECT name FROM employee_profiles WHERE user_id = ${u.id}`;
    const actor = b.asCompanyId ? (await db`SELECT name FROM companies WHERE id = ${b.asCompanyId}`)[0].name : me.name;
    const link = `/posts/${p.id}`;
    const what = p.type === "blog" ? "blog post" : "post";
    if (parentAuthor && parentAuthor !== u.id) {
      await notify(db, [parentAuthor], "comment_replied", { text: `${actor} replied to your comment.`, link });
    }
    if (p.author_user_id !== u.id && p.author_user_id !== parentAuthor) {
      await notify(db, [p.author_user_id], "post_commented", { text: `${actor} commented on your ${what}.`, link });
    }
    reply.code(201);
    return { id: c.id };
  });

  app.patch("/comments/:id", { schema: doc({ tags: ["comments"], summary: "Edit your comment within 15 minutes (CMT-02)", body: CommentUpdateSchema }) }, async (req) => {
    const u = requireVerified(req);
    const [c] = await db`SELECT * FROM comments WHERE id = ${params(req.params)}`;
    if (!c || c.status !== "active") throw notFound("Comment");
    const mine = c.as_company_id ? await isCompanyPoster(db, u.id, c.as_company_id) : c.author_user_id === u.id;
    if (!mine) throw forbidden();
    if (!withinEditWindow(c.created_at)) throw forbidden(`Comments can only be edited for ${LIMITS.editWindowMinutes} minutes`);
    const b = parse(CommentUpdateSchema, req.body);
    if (!c.as_company_id) assertNoPersonalVideo([{ field: "body", text: b.body }]);
    await assertCleanText(db, u.id, [{ field: "body", text: b.body }], "comment");
    await db`UPDATE comments SET body = ${b.body}, edited_at = now() WHERE id = ${c.id}`;
    return { ok: true };
  });

  app.delete("/comments/:id", { schema: doc({ tags: ["comments"], summary: "Delete your comment, or remove a comment on your post (CMT-02)" }) }, async (req) => {
    const u = requireUser(req);
    const [c] = await db`SELECT * FROM comments WHERE id = ${params(req.params)}`;
    if (!c || c.status !== "active") throw notFound("Comment");
    const mine = c.as_company_id ? await isCompanyPoster(db, u.id, c.as_company_id) : c.author_user_id === u.id;
    const post = await loadPost(db, c.post_id);
    if (!mine && !(await ownsPost(db, u.id, post))) throw forbidden();
    await db`UPDATE comments SET status = 'deleted' WHERE id = ${c.id}`;
    return { ok: true };
  });

  // ---- Likes (REA-01) -----------------------------------------------------------------------------
  app.put("/likes/:targetType/:targetId", { schema: doc({ tags: ["likes"], summary: "Like a post or comment (one per person)" }), config: { rateLimit: { max: 300, timeWindow: "1 hour" } } }, async (req) => {
    const u = requireVerified(req);
    const t = parse(LikeParams, req.params);
    let post: any;
    if (t.targetType === "post") post = await visiblePost(t.targetId, u.id);
    else {
      const [c] = await db`SELECT post_id, status FROM comments WHERE id = ${t.targetId}`;
      if (!c || c.status !== "active") throw notFound("Comment");
      await visiblePost(c.post_id, u.id);
    }
    const r = await db`INSERT INTO reactions (target_type, target_id, user_id) VALUES (${t.targetType}, ${t.targetId}, ${u.id}) ON CONFLICT DO NOTHING`;
    if (r.count && post && post.author_user_id !== u.id) {
      const [me] = await db`SELECT name FROM employee_profiles WHERE user_id = ${u.id}`;
      await notify(db, [post.author_user_id], "post_liked", { text: `${me.name} liked your ${post.type === "blog" ? "blog post" : "post"}.`, link: `/posts/${post.id}` });
    }
    const [n] = await db`SELECT count(*)::int AS n FROM reactions WHERE target_type = ${t.targetType} AND target_id = ${t.targetId}`;
    return { liked: true, likeCount: n.n };
  });
  app.delete("/likes/:targetType/:targetId", { schema: doc({ tags: ["likes"], summary: "Remove your like" }) }, async (req) => {
    const u = requireUser(req);
    const t = parse(LikeParams, req.params);
    await db`DELETE FROM reactions WHERE target_type = ${t.targetType} AND target_id = ${t.targetId} AND user_id = ${u.id}`;
    const [n] = await db`SELECT count(*)::int AS n FROM reactions WHERE target_type = ${t.targetType} AND target_id = ${t.targetId}`;
    return { liked: false, likeCount: n.n };
  });
}
