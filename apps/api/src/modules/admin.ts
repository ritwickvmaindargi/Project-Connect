import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ReportResolveSchema, ReportSchema, SuspendSchema, TaxonomyItemSchema, TaxonomyKinds } from "@connect/shared";
import type { Db } from "../db/index.js";
import { audit } from "../lib/audit.js";
import { requirePlatform, requireVerified } from "../lib/auth.js";
import { badRequest, notFound } from "../lib/errors.js";
import { companyStaff, notify } from "../lib/notify.js";
import { emailReport } from "../lib/report-email.js";
import { doc, params, parse } from "../lib/validate.js";

/** Admin list kinds map to tables; the certification list lives in cert_catalog. */
const table = (kind: (typeof TaxonomyKinds)[number]) => (kind === "certifications" ? "cert_catalog" : kind);
const KindParam = z.object({ kind: z.enum(TaxonomyKinds) });
const KindIdParam = z.object({ kind: z.enum(TaxonomyKinds), id: z.coerce.number().int().positive() });

async function suspendUser(db: Db, actorId: string, userId: string, suspended: boolean, reason: string) {
  const [u] = await db`SELECT status FROM users WHERE id = ${userId}`;
  if (!u || u.status === "deleted") throw notFound("User");
  await db`UPDATE users SET status = ${suspended ? "suspended" : "active"}, suspended_reason = ${suspended ? reason : null} WHERE id = ${userId}`;
  if (suspended) await db`UPDATE sessions SET revoked_at = now() WHERE user_id = ${userId} AND revoked_at IS NULL`;
  await audit(db, actorId, suspended ? "admin.suspend_user" : "admin.restore_user", "user", userId, { status: u.status }, { status: suspended ? "suspended" : "active", reason });
}
async function suspendCompany(db: Db, actorId: string, companyId: string, suspended: boolean, reason: string) {
  const [c] = await db`SELECT status, name FROM companies WHERE id = ${companyId}`;
  if (!c) throw notFound("Company");
  await db`UPDATE companies SET status = ${suspended ? "suspended" : "active"}, suspended_reason = ${suspended ? reason : null} WHERE id = ${companyId}`;
  await audit(db, actorId, suspended ? "admin.suspend_company" : "admin.restore_company", "company", companyId, { status: c.status }, { status: suspended ? "suspended" : "active", reason });
  await notify(db, await companyStaff(db, companyId, "admin"), "moderation_outcome", {
    text: suspended ? `${c.name} has been suspended: ${reason}` : `${c.name} has been restored.`, link: `/companies/${companyId}`,
  });
}

export default async function adminRoutes(app: FastifyInstance) {
  const db = app.db;

  // ---- Taxonomy (Phase 0 lists; ADM-02) -------------------------------------------------------
  app.get("/taxonomy", { schema: doc({ tags: ["taxonomy"], summary: "Roles, skills, topics, locations and the certification list", auth: false }) }, async (req) => {
    const all = (req.query as any)?.all === "true" && req.user?.platformRole === "admin";
    const f = all ? db`` : db`WHERE active`;
    return {
      roles: await db`SELECT id, name, industry, active FROM roles ${f} ORDER BY industry, name`,
      skills: await db`SELECT id, name, industry, active FROM skills ${f} ORDER BY name`,
      topics: await db`SELECT id, name, industry, active FROM topics ${f} ORDER BY name`,
      locations: await db`SELECT id, name, state, country, active FROM locations ${f} ORDER BY name`,
      certifications: await db`SELECT id, name, issuer, industry, active FROM cert_catalog ${f} ORDER BY name`,
    };
  });
  app.post("/admin/taxonomy/:kind", { schema: doc({ tags: ["admin"], summary: "Add a list item", body: TaxonomyItemSchema }) }, async (req, reply) => {
    const u = requirePlatform(req, "admin");
    const { kind } = parse(KindParam, req.params);
    const b = parse(TaxonomyItemSchema, req.body);
    if (kind === "roles" && !b.industry) throw badRequest("Roles need an industry");
    if (kind === "topics" && !b.industry) throw badRequest("Topics need an industry: posting topics are about the industry only");
    if (kind === "certifications" && !b.issuer) throw badRequest("Certifications need an issuer");
    const row = kind === "locations"
      ? { name: b.name, state: b.state ?? null, country: b.country ?? "IN", active: b.active }
      : kind === "certifications"
        ? { name: b.name, issuer: b.issuer!, industry: b.industry ?? null, active: b.active }
        : { name: b.name, industry: b.industry ?? null, active: b.active };
    try {
      const [r] = await db`INSERT INTO ${db(table(kind))} ${db(row)} RETURNING id`;
      await audit(db, u.id, "taxonomy.add", kind, String(r.id), null, row);
      reply.code(201);
      return { id: r.id };
    } catch (e: any) {
      if (e?.code === "23505") throw badRequest("That item already exists");
      throw e;
    }
  });
  app.patch("/admin/taxonomy/:kind/:id", { schema: doc({ tags: ["admin"], summary: "Rename or deactivate a list item", body: TaxonomyItemSchema.partial() }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const { kind, id } = parse(KindIdParam, req.params);
    const b = parse(TaxonomyItemSchema.partial(), req.body);
    const fields: Record<string, unknown> = {};
    if (b.name !== undefined) fields.name = b.name;
    if (b.active !== undefined) fields.active = b.active;
    if (kind !== "locations" && b.industry !== undefined) fields.industry = b.industry;
    if (kind === "locations" && b.state !== undefined) fields.state = b.state;
    if (kind === "certifications" && b.issuer !== undefined) fields.issuer = b.issuer;
    if (!Object.keys(fields).length) return { ok: true };
    const [before] = await db`SELECT * FROM ${db(table(kind))} WHERE id = ${id}`;
    if (!before) throw notFound("Item");
    if (kind === "topics" && (fields.active ?? before.active) && !(fields.industry !== undefined ? fields.industry : before.industry)) {
      throw badRequest("Topics need an industry: posting topics are about the industry only");
    }
    await db`UPDATE ${db(table(kind))} SET ${db(fields as any)} WHERE id = ${id}`;
    await audit(db, u.id, "taxonomy.update", kind, String(id), before, fields);
    return { ok: true };
  });

  // ---- Reports (MOD-01, MOD-03) -------------------------------------------------------------
  app.post("/reports", { schema: doc({ tags: ["moderation"], summary: "Report a profile, company, job, post or comment", body: ReportSchema }), config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(ReportSchema, req.body);
    const exists =
      b.targetType === "user" ? await db`SELECT 1 FROM users WHERE id = ${b.targetId}`
      : b.targetType === "company" ? await db`SELECT 1 FROM companies WHERE id = ${b.targetId}`
      : b.targetType === "job" ? await db`SELECT 1 FROM jobs WHERE id = ${b.targetId}`
      : b.targetType === "post" ? await db`SELECT 1 FROM posts WHERE id = ${b.targetId} AND status = 'published'`
      : b.targetType === "comment" ? await db`SELECT 1 FROM comments WHERE id = ${b.targetId} AND status = 'active'`
      // A message can be reported only by the person it was sent to (chats are private).
      : await db`SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ${b.targetId} AND m.status = 'active'
                 AND m.sender_id <> ${u.id} AND (c.user_a = ${u.id} OR c.user_b = ${u.id})`;
    if (!exists.length) throw notFound("Reported item");
    const [r] = await db`INSERT INTO reports (reporter_id, target_type, target_id, kind, reason, details)
      VALUES (${u.id}, ${b.targetType}, ${b.targetId}, ${b.kind}, ${b.reason}, ${b.details ?? null}) RETURNING id`;
    await emailReport(db, r.id);
    reply.code(201);
    return { id: r.id };
  });

  app.get("/admin/reports", { schema: doc({ tags: ["admin"], summary: "Moderation queue, oldest first (48-hour target)" }) }, async (req) => {
    requirePlatform(req, "moderator");
    const q = parse(z.object({ status: z.enum(["open", "actioned", "dismissed"]).default("open"), kind: z.enum(["report", "impersonation"]).optional() }), req.query);
    const rows = await db`
      SELECT r.*, rp.name AS reporter_name,
        CASE r.target_type WHEN 'user' THEN (SELECT name FROM employee_profiles WHERE user_id = r.target_id)
                           WHEN 'company' THEN (SELECT name FROM companies WHERE id = r.target_id)
                           WHEN 'job' THEN (SELECT title FROM jobs WHERE id = r.target_id)
                           WHEN 'post' THEN (SELECT coalesce(title, left(body, 80)) FROM posts WHERE id = r.target_id)
                           WHEN 'comment' THEN (SELECT left(body, 80) FROM comments WHERE id = r.target_id)
                           WHEN 'message' THEN (SELECT 'Message from ' || sp.name || ': ' || left(m.body, 80) FROM messages m JOIN employee_profiles sp ON sp.user_id = m.sender_id WHERE m.id = r.target_id) END AS target_name,
        CASE r.target_type WHEN 'post' THEN r.target_id WHEN 'comment' THEN (SELECT post_id FROM comments WHERE id = r.target_id) END AS post_id,
        extract(epoch FROM now() - r.created_at)/3600 AS age_hours
      FROM reports r JOIN employee_profiles rp ON rp.user_id = r.reporter_id
      WHERE r.status = ${q.status} ${q.kind ? db`AND r.kind = ${q.kind}` : db``}
      ORDER BY r.created_at ASC LIMIT 200`;
    return rows.map((r) => ({
      id: r.id, targetType: r.target_type, targetId: r.target_id, targetName: r.target_name, kind: r.kind, reason: r.reason, details: r.details,
      status: r.status, reporter: { id: r.reporter_id, name: r.reporter_name }, createdAt: r.created_at, ageHours: Math.round(Number(r.age_hours)),
      overdue: Number(r.age_hours) > 48, resolutionNote: r.resolution_note, postId: r.post_id ?? null,
    }));
  });

  app.post("/admin/reports/:id/resolve", { schema: doc({ tags: ["admin"], summary: "Resolve a report, optionally suspending the target", body: ReportResolveSchema }) }, async (req) => {
    const u = requirePlatform(req, "moderator");
    const id = params(req.params);
    const b = parse(ReportResolveSchema, req.body);
    const [r] = await db`SELECT * FROM reports WHERE id = ${id}`;
    if (!r) throw notFound("Report");
    if (r.status !== "open") throw badRequest("This report is already resolved");
    await db.begin(async (tx) => {
      if (b.outcome === "actioned" && b.suspendTarget) {
        const reason = b.note || `Report: ${r.reason}`;
        if (r.target_type === "user") await suspendUser(tx, u.id, r.target_id, true, reason);
        else if (r.target_type === "company") await suspendCompany(tx, u.id, r.target_id, true, reason);
        else if (r.target_type === "job") {
          await tx`UPDATE jobs SET status = 'deleted', deleted_at = now() WHERE id = ${r.target_id}`;
          await audit(tx, u.id, "admin.remove_job", "job", r.target_id, null, { reason });
        } else if (r.target_type === "post") {
          const [p] = await tx`UPDATE posts SET status = 'removed', removed_reason = ${reason}, updated_at = now() WHERE id = ${r.target_id} RETURNING author_user_id`;
          await audit(tx, u.id, "admin.remove_post", "post", r.target_id, null, { reason });
          if (p) await notify(tx, [p.author_user_id], "moderation_outcome", { text: `A post of yours was removed for breaking the community guidelines: ${reason}` });
        } else if (r.target_type === "message") {
          const [m] = await tx`UPDATE messages SET status = 'removed' WHERE id = ${r.target_id} RETURNING sender_id`;
          await audit(tx, u.id, "admin.remove_message", "message", r.target_id, null, { reason });
          if (m) await notify(tx, [m.sender_id], "moderation_outcome", { text: `A message you sent was removed for breaking the community guidelines: ${reason}` });
        } else if (r.target_type === "comment") {
          const [c] = await tx`UPDATE comments SET status = 'removed' WHERE id = ${r.target_id} RETURNING author_user_id`;
          await audit(tx, u.id, "admin.remove_comment", "comment", r.target_id, null, { reason });
          if (c) await notify(tx, [c.author_user_id], "moderation_outcome", { text: `A comment of yours was removed for breaking the community guidelines: ${reason}` });
        }
      }
      await tx`UPDATE reports SET status = ${b.outcome}, resolved_by = ${u.id}, resolved_at = now(), resolution_note = ${b.note ?? null} WHERE id = ${id}`;
      await audit(tx, u.id, "report.resolve", "report", id, { status: "open" }, { status: b.outcome, suspendTarget: b.suspendTarget });
      await notify(tx, [r.reporter_id], "moderation_outcome", {
        text: b.outcome === "actioned" ? "Thanks for your report. We have taken action." : "Thanks for your report. We reviewed it and found no violation.",
      });
    });
    return { ok: true };
  });

  // ---- Off-topic posts (Q4) ------------------------------------------------------------------
  app.get("/admin/off-topic", { schema: doc({ tags: ["admin"], summary: "Posts readers flagged as not about their topic, waiting for review" }) }, async (req) => {
    requirePlatform(req, "moderator");
    const rows = await db`
      SELECT p.id, p.type, coalesce(p.title, left(p.body, 140)) AS excerpt, p.off_topic_at, t.name AS topic,
        coalesce(co.name, ap.name) AS author_name,
        (SELECT count(*)::int FROM post_flags f WHERE f.post_id = p.id AND f.topic_id = p.topic_id) AS flags
      FROM posts p JOIN employee_profiles ap ON ap.user_id = p.author_user_id LEFT JOIN companies co ON co.id = p.author_company_id
      LEFT JOIN topics t ON t.id = p.topic_id
      WHERE p.off_topic_at IS NOT NULL AND p.off_topic_cleared_at IS NULL AND p.status = 'published' ORDER BY p.off_topic_at LIMIT 200`;
    return rows.map((r) => ({ id: r.id, type: r.type, excerpt: r.excerpt, topic: r.topic, authorName: r.author_name, flags: r.flags, flaggedAt: r.off_topic_at }));
  });
  app.post("/admin/posts/:id/off-topic", { schema: doc({ tags: ["admin"], summary: "Keep a flagged post in its topic, or confirm it is off-topic", body: z.object({ keep: z.boolean() }) }) }, async (req) => {
    const u = requirePlatform(req, "moderator");
    const id = params(req.params);
    const { keep } = parse(z.object({ keep: z.boolean() }), req.body);
    const [p] = await db`SELECT id, off_topic_at FROM posts WHERE id = ${id}`;
    if (!p) throw notFound("Post");
    // Keep: back in its topic, and further flags for this topic no longer move it. Confirm: stays out of the topic.
    if (keep) await db`UPDATE posts SET off_topic_at = NULL, off_topic_cleared_at = now() WHERE id = ${id}`;
    else await db`UPDATE posts SET off_topic_cleared_at = now() WHERE id = ${id}`;
    await audit(db, u.id, keep ? "admin.keep_in_topic" : "admin.confirm_off_topic", "post", id, { offTopicAt: p.off_topic_at }, { keep });
    return { ok: true };
  });

  // ---- Suspensions and lookups (ADM-03) -----------------------------------------------------
  app.post("/admin/users/:id/suspend", { schema: doc({ tags: ["admin"], summary: "Suspend or restore a user", body: SuspendSchema }) }, async (req) => {
    const u = requirePlatform(req, "moderator");
    const id = params(req.params);
    if (id === u.id) throw badRequest("You cannot suspend yourself");
    const b = parse(SuspendSchema, req.body);
    await db.begin((tx) => suspendUser(tx, u.id, id, b.suspended, b.reason));
    return { ok: true };
  });
  app.post("/admin/companies/:id/suspend", { schema: doc({ tags: ["admin"], summary: "Suspend or restore a company", body: SuspendSchema }) }, async (req) => {
    const u = requirePlatform(req, "moderator");
    const b = parse(SuspendSchema, req.body);
    await db.begin((tx) => suspendCompany(tx, u.id, params(req.params), b.suspended, b.reason));
    return { ok: true };
  });
  // ---- Overview (BRD metrics dashboard): what the admin console opens on --------------------------
  app.get("/admin/stats", { schema: doc({ tags: ["admin"], summary: "Platform totals for the admin console overview" }) }, async (req) => {
    requirePlatform(req, "moderator");
    const IST = db`(now() AT TIME ZONE 'Asia/Kolkata')::date`;
    const [people] = await db`
      SELECT count(*) FILTER (WHERE u.status <> 'deleted')::int AS total,
        count(*) FILTER (WHERE u.status = 'active')::int AS active,
        count(*) FILTER (WHERE u.status = 'suspended')::int AS suspended,
        count(*) FILTER (WHERE u.status <> 'deleted' AND u.created_at > now() - interval '7 days')::int AS new7d,
        count(*) FILTER (WHERE u.status <> 'deleted' AND (u.created_at AT TIME ZONE 'Asia/Kolkata')::date = ${IST})::int AS today,
        count(*) FILTER (WHERE u.status <> 'deleted' AND p.career_stage = 'working')::int AS working,
        count(*) FILTER (WHERE u.status <> 'deleted' AND p.career_stage = 'fresher')::int AS fresher,
        count(*) FILTER (WHERE u.status <> 'deleted' AND p.career_stage = 'student')::int AS student,
        count(*) FILTER (WHERE u.status <> 'deleted' AND u.email_verified_at IS NULL)::int AS unverified_email,
        count(*) FILTER (WHERE u.status <> 'deleted' AND p.open_to_work)::int AS open_to_work,
        count(*) FILTER (WHERE u.status <> 'deleted' AND u.invited_by IS NOT NULL)::int AS invited,
        count(*) FILTER (WHERE u.status <> 'deleted' AND u.invited_by IS NOT NULL AND u.created_at > now() - interval '7 days')::int AS invited7d
      FROM users u JOIN employee_profiles p ON p.user_id = u.id WHERE u.platform_role = 'user'`;
    const [staff] = await db`SELECT count(*) FILTER (WHERE platform_role = 'admin')::int AS admins, count(*) FILTER (WHERE platform_role = 'moderator')::int AS moderators FROM users WHERE platform_role <> 'user' AND status <> 'deleted'`;
    const [companies] = await db`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE verification_status = 'verified')::int AS verified,
        count(*) FILTER (WHERE verification_status IN ('unverified','under_review'))::int AS unverified,
        count(*) FILTER (WHERE type = 'agency')::int AS agencies, count(*) FILTER (WHERE status = 'suspended')::int AS suspended,
        count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS new7d
      FROM companies WHERE NOT is_platform`;
    const [employment] = await db`SELECT count(*) FILTER (WHERE status = 'verified')::int AS verified, count(*) FILTER (WHERE status = 'pending')::int AS pending FROM employment_entries`;
    const [posts] = await db`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE type = 'diary')::int AS diary, count(*) FILTER (WHERE type = 'achievement')::int AS achievement,
        count(*) FILTER (WHERE type = 'blog')::int AS blog, count(*) FILTER (WHERE type = 'team_photo')::int AS team_photo,
        count(*) FILTER (WHERE type = 'reshare')::int AS reshare,
        count(*) FILTER (WHERE (coalesce(published_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date = ${IST})::int AS today,
        count(*) FILTER (WHERE coalesce(published_at, created_at) > now() - interval '7 days')::int AS new7d
      FROM posts WHERE status = 'published'`;
    const [removedPosts] = await db`SELECT count(*)::int AS n FROM posts WHERE status = 'removed'`;
    const [comments] = await db`SELECT count(*) FILTER (WHERE status = 'active')::int AS total, count(*) FILTER (WHERE status = 'active' AND created_at > now() - interval '7 days')::int AS new7d FROM comments`;
    const [likes] = await db`SELECT count(*)::int AS total FROM reactions`;
    const [follows] = await db`SELECT count(*)::int AS total FROM follows`;
    const [jobs] = await db`
      SELECT count(*) FILTER (WHERE status = 'open')::int AS open, count(*) FILTER (WHERE status = 'draft')::int AS draft,
        count(*) FILTER (WHERE status IN ('finalized','auto_closed'))::int AS closed,
        count(*) FILTER (WHERE status <> 'deleted' AND published_at > now() - interval '7 days')::int AS new7d,
        count(*) FILTER (WHERE status = 'open' AND company_id IN (SELECT id FROM companies WHERE is_platform))::int AS listed_open,
        (SELECT count(*)::int FROM job_apply_clicks) AS listed_apply_clicks
      FROM jobs`;
    const [applications] = await db`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE status IN ('applied','viewed','shortlisted','interview'))::int AS active,
        count(*) FILTER (WHERE status = 'hired')::int AS hired, count(*) FILTER (WHERE submitted_at > now() - interval '7 days')::int AS new7d
      FROM applications`;
    const [courses] = await db`
      SELECT count(*) FILTER (WHERE status = 'published')::int AS published, count(*) FILTER (WHERE status = 'draft')::int AS draft,
        (SELECT count(*)::int FROM course_enrolments) AS enrolments,
        (SELECT count(*)::int FROM course_badges WHERE revoked_at IS NULL AND expires_at > now()) AS badges
      FROM courses`;
    const [moderation] = await db`
      SELECT count(*) FILTER (WHERE status = 'open')::int AS open_reports,
        count(*) FILTER (WHERE status = 'open' AND created_at < now() - interval '48 hours')::int AS overdue_reports,
        (SELECT count(*)::int FROM posts WHERE off_topic_at IS NOT NULL AND off_topic_cleared_at IS NULL AND status = 'published') AS off_topic
      FROM reports`;
    const daily = await db`
      SELECT to_char(d, 'YYYY-MM-DD') AS day,
        (SELECT count(*)::int FROM users u WHERE u.platform_role = 'user' AND (u.created_at AT TIME ZONE 'Asia/Kolkata')::date = d) AS signups,
        (SELECT count(*)::int FROM posts p WHERE p.status = 'published' AND (coalesce(p.published_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')::date = d) AS posts
      FROM generate_series(0, 13) AS g(i), LATERAL (SELECT ${IST} - 13 + g.i AS d) x ORDER BY d`;
    return {
      people: { total: people.total, active: people.active, suspended: people.suspended, new7d: people.new7d, today: people.today,
        working: people.working, fresher: people.fresher, student: people.student, unverifiedEmail: people.unverified_email, openToWork: people.open_to_work,
        invited: people.invited, invited7d: people.invited7d },
      staff, companies, employment,
      posts: { total: posts.total, today: posts.today, new7d: posts.new7d, removed: removedPosts.n,
        byType: { diary: posts.diary, achievement: posts.achievement, blog: posts.blog, team_photo: posts.team_photo, reshare: posts.reshare } },
      comments, likes: likes.total, follows: follows.total, jobs, applications, courses,
      moderation: { openReports: moderation.open_reports, overdueReports: moderation.overdue_reports, offTopic: moderation.off_topic },
      daily,
    };
  });
  app.get("/admin/users", { schema: doc({ tags: ["admin"], summary: "Find users by name or email" }) }, async (req) => {
    requirePlatform(req, "moderator");
    const q = parse(z.object({ q: z.string().trim().max(100).default("") }), req.query);
    return db`SELECT u.id, u.email, u.status, u.platform_role AS "platformRole", u.created_at AS "createdAt", p.name FROM users u JOIN employee_profiles p ON p.user_id = u.id
              WHERE u.email ILIKE ${"%" + q.q + "%"} OR p.name ILIKE ${"%" + q.q + "%"} ORDER BY u.created_at DESC LIMIT 50`;
  });
  app.get("/admin/companies", { schema: doc({ tags: ["admin"], summary: "Find companies" }) }, async (req) => {
    requirePlatform(req, "moderator");
    const q = parse(z.object({ q: z.string().trim().max(100).default("") }), req.query);
    return db`SELECT id, name, domain, type, verification_status AS "verificationStatus", status, created_at AS "createdAt" FROM companies
              WHERE name ILIKE ${"%" + q.q + "%"} OR domain ILIKE ${"%" + q.q + "%"} ORDER BY created_at DESC LIMIT 50`;
  });
  app.put("/admin/users/:id/platform-role", { schema: doc({ tags: ["admin"], summary: "Make someone a Moderator or Platform Admin", body: z.object({ role: z.enum(["user", "moderator", "admin"]) }) }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const b = parse(z.object({ role: z.enum(["user", "moderator", "admin"]) }), req.body);
    if (id === u.id) throw badRequest("You cannot change your own platform role");
    const [before] = await db`SELECT platform_role FROM users WHERE id = ${id}`;
    if (!before) throw notFound("User");
    await db`UPDATE users SET platform_role = ${b.role} WHERE id = ${id}`;
    await audit(db, u.id, "admin.platform_role", "user", id, { role: before.platform_role }, { role: b.role });
    return { ok: true };
  });
  app.get("/admin/audit", { schema: doc({ tags: ["admin"], summary: "Audit log (ADM-03)" }) }, async (req) => {
    requirePlatform(req, "admin");
    const q = parse(z.object({ targetType: z.string().max(40).optional(), targetId: z.string().max(80).optional(), adminOnly: z.enum(["true", "false"]).optional() }), req.query);
    return db`SELECT a.id, a.actor_id AS "actorId", p.name AS "actorName", a.action, a.target_type AS "targetType", a.target_id AS "targetId", a.before, a.after, a.at
              FROM audit_log a LEFT JOIN employee_profiles p ON p.user_id = a.actor_id
              WHERE true ${q.targetType ? db`AND a.target_type = ${q.targetType}` : db``} ${q.targetId ? db`AND a.target_id = ${q.targetId}` : db``}
              ${q.adminOnly === "true" ? db`AND (a.action LIKE 'admin.%' OR a.action LIKE 'report.%' OR a.action LIKE 'taxonomy.%')` : db``}
              ORDER BY a.at DESC LIMIT 200`;
  });
}
