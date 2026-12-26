import { LIMITS, YOUTUBE_PEOPLE_MESSAGE, hasYouTubeLink, youtubeId } from "@connect/shared";
import type { PendingQuery, Row } from "postgres";
import type { Db } from "../db/index.js";
import type { AuthUser } from "./auth.js";
import { getCompany, memberRole } from "./company.js";
import { audit } from "./audit.js";
import { badRequest, forbidden, tooMany } from "./errors.js";
import { mediaUrl } from "./media.js";
import { checkText, dupKey, type FilterKind } from "./textfilter.js";

/** P2: roles that may write blogs and comment on behalf of a company (Owner, Admin, Content Editor). */
export const POSTING_ROLES = ["owner", "admin", "content_editor"] as const;

/** Checks the caller may publish as the company: a posting role, and the company is verified (COM-03) and active. */
export async function requireCompanyPoster(db: Db, user: AuthUser, companyId: string, opts: { allowUnverified?: boolean } = {}) {
  const company = await getCompany(db, companyId);
  const role = await memberRole(db, companyId, user.id);
  if (!role || !(POSTING_ROLES as readonly string[]).includes(role)) throw forbidden("Only Owners, Admins and Content Editors can post for this company");
  if (company.status === "suspended") throw forbidden("This company is suspended");
  if (!opts.allowUnverified && company.verification_status !== "verified") throw forbidden("The company must be verified before it can post");
  return { company, role };
}

export async function isCompanyPoster(db: Db, userId: string | null, companyId: string | null) {
  if (!userId || !companyId) return false;
  const role = await memberRole(db, companyId, userId);
  return !!role && (POSTING_ROLES as readonly string[]).includes(role);
}

/** Start of "today" in India time (P3), as a SQL fragment. */
const todayStart = (db: Db) => db`(date_trunc('day', now() AT TIME ZONE ${LIMITS.postDayTimeZone}) AT TIME ZONE ${LIMITS.postDayTimeZone})`;

/**
 * POST-01 / A5: a person's own posts published today, deleted ones included (P3). Diaries and reshares share
 * the same daily limit (17 Dec); achievement cards from the profile do not count.
 */
export async function diariesToday(db: Db, userId: string) {
  const [r] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM posts WHERE type IN ('diary','reshare') AND author_user_id = ${userId} AND published_at >= ${todayStart(db)}`;
  return r.n;
}
/** POST-05 / A5: company feed posts published today (blogs and team photos). Job posts do not count. */
export async function companyPostsToday(db: Db, companyId: string) {
  const [r] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM posts WHERE author_company_id = ${companyId} AND published_at >= ${todayStart(db)}`;
  return r.n;
}
export async function assertDiaryQuota(db: Db, userId: string) {
  if ((await diariesToday(db, userId)) >= LIMITS.dailyDiaries) throw tooMany(`You can post ${LIMITS.dailyDiaries} times a day, diaries and reshares together. Try again tomorrow.`);
}
export async function assertCompanyQuota(db: Db, companyId: string) {
  if ((await companyPostsToday(db, companyId)) >= LIMITS.dailyCompanyPosts) throw tooMany(`A company can publish ${LIMITS.dailyCompanyPosts} posts a day. Try again tomorrow.`);
}

/**
 * R1: automated text filters (MOD-02/04). Throws a 400 naming the field when the text has bad language or
 * looks like spam, and records the block (rule, kind, first 200 characters) in the audit log for moderators.
 */
export async function assertCleanText(db: Db, userId: string, fields: { field: string; text: string | null | undefined }[], kind: FilterKind) {
  for (const f of fields) {
    const hit = checkText(f.text, kind);
    if (!hit) continue;
    await audit(db, userId, "content.filtered", "user", userId, null, { rule: hit.rule, kind, field: f.field, text: (f.text ?? "").slice(0, 200) });
    throw badRequest(hit.message, [{ field: f.field, message: hit.message }]);
  }
}

/** R2: the same diary text as one of your own diaries from the last 7 days is blocked (deleted ones included). */
export async function assertNotDuplicateDiary(db: Db, userId: string, body: string, exceptId?: string) {
  const key = dupKey(body);
  const recent = await db`SELECT id, body FROM posts WHERE type = 'diary' AND author_user_id = ${userId}
                          AND published_at > now() - interval '7 days' ${exceptId ? db`AND id <> ${exceptId}` : db``}`;
  if (recent.some((r) => dupKey(r.body) === key)) {
    const m = "You already posted this recently. Write something new.";
    throw badRequest(m, [{ field: "body", message: m }]);
  }
}

/**
 * R3: copy-paste comments. A comment of 25+ characters that you already left on this post, or on 3 other posts
 * in the last 24 hours, is blocked. Short ones ("Congratulations!") can be repeated freely.
 */
export async function assertNotDuplicateComment(db: Db, userId: string, postId: string, body: string) {
  const key = dupKey(body);
  if (key.length < 25) return;
  const recent = await db`SELECT post_id, body FROM comments WHERE author_user_id = ${userId} AND created_at > now() - interval '24 hours'`;
  const same = recent.filter((r) => dupKey(r.body) === key);
  if (same.some((r) => r.post_id === postId) || new Set(same.map((r) => r.post_id)).size >= 3) {
    const m = "You've posted this same comment several times. Write something specific to this post.";
    throw badRequest(m, [{ field: "body", message: m }]);
  }
}

/** True while the 15-minute edit window (POST-06, CMT-02) is open. */
export const withinEditWindow = (from: Date | null) => !!from && Date.now() - from.getTime() <= LIMITS.editWindowMinutes * 60e3;

/**
 * Feed visibility for a viewer, as a SQL fragment on alias `p` (posts), `au` (author user), `co` (company):
 * published, author and company active, nothing from accounts the viewer blocked or muted, nothing from
 * people who blocked the viewer, and nothing in topics the viewer muted (FEED-02). Personal posts of admin and
 * moderator accounts, written before they became staff, are hidden too (SS3).
 * A reshare is visible only while the post it reshares is visible to the same viewer under the same rules.
 */
export function visibleTo(db: Db, viewerId: string | null, opts: { includeMutes?: boolean; nested?: boolean } = {}): PendingQuery<Row[]> {
  const mutes = opts.includeMutes !== false;
  return db`
    p.status = 'published' AND au.status = 'active' AND (co.status = 'active' OR (co.id IS NULL AND au.platform_role = 'user'))
    ${viewerId ? db`
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = ${viewerId} ${mutes ? db`` : db`AND b.kind = 'block'`}
        AND ((p.author_company_id IS NULL AND b.blocked_type = 'user' AND b.blocked_id = p.author_user_id)
          OR (p.author_company_id IS NOT NULL AND b.blocked_type = 'company' AND b.blocked_id = p.author_company_id)))
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_user_id = p.author_user_id AND p.author_company_id IS NULL
        AND b.blocked_type = 'user' AND b.blocked_id = ${viewerId} AND b.kind = 'block')
      ${mutes ? db`AND (p.topic_id IS NULL OR NOT EXISTS (SELECT 1 FROM topic_mutes tm WHERE tm.user_id = ${viewerId} AND tm.topic_id = p.topic_id))` : db``}
    ` : db``}
    ${opts.nested ? db`` : db`AND (p.reshare_of IS NULL OR p.reshare_of IN (SELECT p.id FROM ${postFrom(db)} WHERE ${visibleTo(db, viewerId, { ...opts, nested: true })}))`}`;
}

/** Base FROM clause matching `visibleTo` aliases. */
export const postFrom = (db: Db) => db`
  posts p JOIN users au ON au.id = p.author_user_id JOIN employee_profiles ap ON ap.user_id = p.author_user_id
  LEFT JOIN companies co ON co.id = p.author_company_id LEFT JOIN topics t ON t.id = p.topic_id`;

/** Plain-text excerpt of a Markdown blog body: images dropped, links unwrapped, headings end with a colon. */
const stripMarkdown = (s: string) =>
  s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s*(.+?)\s*#*$/gm, "$1:").replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "").replace(/^\s*>\s?/gm, "")
    .replace(/[*_`~]+/g, "").replace(/\s+/g, " ").trim();

/**
 * Loads posts by id in the given order and shapes them for the API. `full` returns the whole blog body;
 * lists get a short excerpt instead.
 */
export async function shapePosts(db: Db, ids: string[], viewerId: string | null, opts: { full?: boolean } = {}) {
  if (!ids.length) return [];
  const rows = await db`
    SELECT p.*, ap.name AS author_name, ap.headline AS author_headline, ap.avatar_url AS author_avatar, ap.career_stage, ap.industry AS author_industry,
      co.name AS company_name, co.verification_status AS company_verification, co.logo_url AS company_logo, co.industry AS company_industry,
      t.name AS topic_name,
      (SELECT count(*)::int FROM reactions r WHERE r.target_type = 'post' AND r.target_id = p.id) AS like_count,
      (SELECT count(*)::int FROM comments c WHERE c.post_id = p.id AND c.status = 'active') AS comment_count,
      (SELECT count(*)::int FROM posts r WHERE r.reshare_of = p.id AND r.status = 'published') AS reshare_count,
      ${viewerId ? db`EXISTS (SELECT 1 FROM posts r WHERE r.reshare_of = p.id AND r.author_user_id = ${viewerId} AND r.status = 'published')` : db`false`} AS viewer_reshared,
      ${viewerId ? db`EXISTS (SELECT 1 FROM reactions r WHERE r.target_type = 'post' AND r.target_id = p.id AND r.user_id = ${viewerId})` : db`false`} AS viewer_liked,
      ${viewerId ? db`EXISTS (SELECT 1 FROM post_flags f WHERE f.post_id = p.id AND f.user_id = ${viewerId} AND f.topic_id IS NOT DISTINCT FROM p.topic_id)` : db`false`} AS viewer_flagged,
      ed.institution, ed.degree, ed.field AS ed_field, ed.start_year, ed.end_year,
      ce.name AS cert_name, ce.issuer AS cert_issuer, ce.issued_on AS cert_issued_on, ce.credential_ref AS cert_ref, ce.course_badge_id AS cert_badge_id
    FROM posts p JOIN employee_profiles ap ON ap.user_id = p.author_user_id
    LEFT JOIN companies co ON co.id = p.author_company_id LEFT JOIN topics t ON t.id = p.topic_id
    LEFT JOIN education ed ON ed.id = p.education_id LEFT JOIN certifications ce ON ce.id = p.certification_id
    WHERE p.id = ANY(${ids}::uuid[])`;
  const posterOf = new Map<string, boolean>();
  if (viewerId) {
    const cos = [...new Set(rows.filter((r) => r.author_company_id).map((r) => r.author_company_id as string))];
    if (cos.length) {
      const m = await db`SELECT company_id FROM company_members WHERE user_id = ${viewerId} AND company_id = ANY(${cos}::uuid[]) AND role = ANY(${POSTING_ROLES as unknown as string[]})`;
      for (const r of m) posterOf.set(r.company_id, true);
    }
  }
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  // Reshares (17 Dec) carry the original post, shaped for this viewer, or null once it is no longer visible.
  const originalIds = [...new Set(rows.filter((r) => r.reshare_of).map((r) => r.reshare_of as string))];
  const originals = new Map<string, any>();
  if (originalIds.length) {
    const vis = await db`SELECT p.id FROM ${postFrom(db)} WHERE p.id = ANY(${originalIds}::uuid[]) AND ${visibleTo(db, viewerId, { includeMutes: false })}`;
    for (const o of await shapePosts(db, vis.map((r) => r.id as string), viewerId)) originals.set(o.id, o);
  }
  // Team photos (POST-03): photos in order, and tags the tagged people have not removed.
  const photoIds = rows.filter((r) => r.type === "team_photo").map((r) => r.id as string);
  const photos = new Map<string, { id: string; url: string; width: number; height: number }[]>();
  const tags = new Map<string, { id: string; name: string; avatarUrl: string | null }[]>();
  if (photoIds.length) {
    for (const m of await db`SELECT pm.post_id, m.id, m.width, m.height FROM post_media pm JOIN media m ON m.id = pm.media_id
                             WHERE pm.post_id = ANY(${photoIds}::uuid[]) ORDER BY pm.position`) {
      if (!photos.has(m.post_id)) photos.set(m.post_id, []);
      photos.get(m.post_id)!.push({ id: m.id, url: mediaUrl(m.id), width: m.width, height: m.height });
    }
  }
  // 17 Dec: people also tag their company, verified colleagues and followers in their diaries.
  const taggable = rows.filter((r) => r.type === "team_photo" || r.type === "diary").map((r) => r.id as string);
  const companyTags = new Map<string, { id: string; name: string; logoUrl: string | null; viewerCanRemove: boolean }[]>();
  if (taggable.length) {
    for (const t of await db`SELECT pt.post_id, pt.user_id, ep.name, ep.avatar_url FROM post_tags pt JOIN users u ON u.id = pt.user_id
                             JOIN employee_profiles ep ON ep.user_id = pt.user_id
                             WHERE pt.post_id = ANY(${taggable}::uuid[]) AND pt.removed_at IS NULL AND u.status = 'active' AND u.platform_role = 'user' ORDER BY ep.name`) {
      if (!tags.has(t.post_id)) tags.set(t.post_id, []);
      tags.get(t.post_id)!.push({ id: t.user_id, name: t.name, avatarUrl: t.avatar_url });
    }
    for (const t of await db`SELECT ct.post_id, c.id, c.name, c.logo_url,
                             ${viewerId ? db`EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.user_id = ${viewerId} AND m.role IN ('owner','admin'))` : db`false`} AS can_remove
                             FROM post_company_tags ct JOIN companies c ON c.id = ct.company_id
                             WHERE ct.post_id = ANY(${taggable}::uuid[]) AND ct.removed_at IS NULL AND c.status <> 'suspended' ORDER BY c.name`) {
      if (!companyTags.has(t.post_id)) companyTags.set(t.post_id, []);
      companyTags.get(t.post_id)!.push({ id: t.id, name: t.name, logoUrl: t.logo_url, viewerCanRemove: t.can_remove });
    }
  }
  return ids.map((id) => byId.get(id)).filter(Boolean).map((p: any) => {
    const isCompany = !!p.author_company_id;
    const owns = isCompany ? posterOf.has(p.author_company_id) : viewerId === p.author_user_id;
    const editable = owns && (p.status === "draft" || (p.status === "published" && withinEditWindow(p.published_at)));
    const body: string = p.body;
    return {
      id: p.id,
      type: p.type,
      status: p.status,
      author: isCompany
        ? { type: "company", id: p.author_company_id, name: p.company_name, verified: p.company_verification === "verified", logoUrl: p.company_logo }
        : { type: "user", id: p.author_user_id, name: p.author_name, headline: p.author_headline, isFresher: p.career_stage === "fresher", isStudent: p.career_stage === "student", avatarUrl: p.author_avatar },
      // For company posts, the member who wrote it is shown only to the company's own posters.
      writtenBy: isCompany && owns ? { id: p.author_user_id, name: p.author_name } : undefined,
      industry: p.company_industry ?? p.author_industry ?? null,
      title: p.title,
      body: p.type === "blog" && !opts.full ? undefined : body,
      // 17 Dec: companies can share YouTube videos; the first one in a blog or team-photo caption is shown on the card.
      videoId: isCompany ? youtubeId(body ?? "") : null,
      excerpt: p.type === "blog" ? stripMarkdown(body).slice(0, 280) + (body.length > 280 ? "…" : "") : undefined,
      topic: p.topic_id ? { id: p.topic_id, name: p.topic_name } : null,
      coverUrl: p.cover_url,
      achievement: p.type === "achievement"
        ? p.education_id
          ? { kind: "education", institution: p.institution, degree: p.degree, field: p.ed_field, startYear: p.start_year, endYear: p.end_year, selfDeclared: true }
          : { kind: "certification", name: p.cert_name, issuer: p.cert_issuer, issuedOn: p.cert_issued_on, credentialRef: p.cert_ref, selfDeclared: !p.cert_badge_id, verifiedCourse: !!p.cert_badge_id }
        : undefined,
      photos: p.type === "team_photo" ? photos.get(p.id) ?? [] : undefined,
      tagged: p.type === "team_photo" || p.type === "diary" ? tags.get(p.id) ?? [] : undefined,
      taggedCompanies: p.type === "diary" ? companyTags.get(p.id) ?? [] : undefined,
      viewerTagged: !!viewerId && (tags.get(p.id) ?? []).some((t) => t.id === viewerId),
      // Q4: readers can flag a post with a topic as not about that topic; enough flags take it out of the topic.
      offTopic: !!p.off_topic_at,
      viewerFlaggedOffTopic: p.viewer_flagged,
      canFlagOffTopic: !!viewerId && !owns && p.topic_id != null && p.status === "published",
      publishedAt: p.published_at,
      createdAt: p.created_at,
      editedAt: p.edited_at,
      likeCount: p.like_count,
      commentCount: p.comment_count,
      viewerLiked: p.viewer_liked,
      canEdit: editable,
      editableUntil: p.status === "published" && owns ? new Date(p.published_at.getTime() + LIMITS.editWindowMinutes * 60e3) : null,
      canDelete: owns && p.status !== "deleted" && p.status !== "removed",
      reshareOf: p.type === "reshare" ? originals.get(p.reshare_of) ?? null : undefined,
      reshareCount: p.reshare_count,
      viewerReshared: p.viewer_reshared,
      // Anyone signed in can reshare someone else's published post (not their own, and not a reshare itself).
      canReshare: !!viewerId && p.type !== "reshare" && p.status === "published" && (isCompany || p.author_user_id !== viewerId),
    };
  });
}

/** 17 Dec: companies can share YouTube videos; people cannot (diaries already allow no links at all). */
export function assertNoPersonalVideo(fields: { field: string; text: string | null | undefined }[]) {
  for (const f of fields) {
    if (f.text && hasYouTubeLink(f.text)) throw badRequest(YOUTUBE_PEOPLE_MESSAGE, [{ field: f.field, message: YOUTUBE_PEOPLE_MESSAGE }]);
  }
}
