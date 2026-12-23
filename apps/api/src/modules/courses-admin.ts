import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  BadgeRevokeSchema, ChapterOrderSchema, ChapterSchema, CourseGrantSchema, CourseSchema, CourseStatusSchema, LIMITS, QuestionSchema,
} from "@connect/shared";
import { audit } from "../lib/audit.js";
import { requirePlatform } from "../lib/auth.js";
import { badRequest, conflict, notFound, unprocessable } from "../lib/errors.js";
import { isImageType, storeImage } from "../lib/media.js";
import { doc, params, parse } from "../lib/validate.js";
import type { Db } from "../db/index.js";
import { courseView, enrol, loadCourse } from "./courses.js";

const tags = ["admin", "courses"];
const ChapterParams = z.object({ id: z.string().uuid(), chapterId: z.string().uuid() });
const QuestionParams = z.object({ id: z.string().uuid(), questionId: z.string().uuid() });

/** Marks uploaded images used in a chapter (or cover) as attached so the cleanup sweep keeps them. */
async function attachImages(db: Db, ...texts: (string | null | undefined)[]) {
  const ids = texts.flatMap((t) => [...(t ?? "").matchAll(/\/api\/media\/([0-9a-f-]{36})/g)].map((m) => m[1]));
  if (ids.length) await db`UPDATE media SET attached = true WHERE id = ANY(${ids}::uuid[]) AND purpose = 'course_image'`;
}

async function checkRefs(db: Db, b: { roleIds: number[]; skillIds: number[]; certCatalogId?: number | null }) {
  if (b.roleIds.length) {
    const rows = await db`SELECT id FROM roles WHERE id = ANY(${b.roleIds}::int[])`;
    if (rows.length !== new Set(b.roleIds).size) throw badRequest("Unknown role");
  }
  if (b.skillIds.length) {
    const rows = await db`SELECT id FROM skills WHERE id = ANY(${b.skillIds}::int[])`;
    if (rows.length !== new Set(b.skillIds).size) throw badRequest("Unknown skill");
  }
  if (b.certCatalogId) {
    const [c] = await db`SELECT id FROM cert_catalog WHERE id = ${b.certCatalogId} AND active`;
    if (!c) throw badRequest("Unknown certification");
  }
}

/** What stops a course from being published (COU-29, COU-31). */
async function publishProblems(db: Db, c: any) {
  const problems: string[] = [];
  if (c.chapter_count < 1) problems.push("Add at least one chapter");
  const [empty] = await db`SELECT title FROM course_chapters WHERE course_id = ${c.id} AND char_length(trim(body)) = 0 LIMIT 1`;
  if (empty) problems.push(`Chapter "${empty.title}" has no content`);
  if (c.question_count < c.questions_drawn) problems.push(`The exam draws ${c.questions_drawn} questions but the bank has ${c.question_count}. Add more questions or lower the number drawn.`);
  return problems;
}

/** Courses area of the admin console (COU-28 to COU-32). Platform Admins only. */
export default async function courseAdminRoutes(app: FastifyInstance) {
  const db = app.db;
  for (const t of ["image/jpeg", "image/png", "image/webp"]) {
    // media.ts registers these parsers in its own plugin scope; course image uploads need them here too.
    if (!app.hasContentTypeParser(t)) app.addContentTypeParser(t, { parseAs: "buffer", bodyLimit: LIMITS.imageMaxBytes + 1024 }, (_r, body, done) => done(null, body));
  }

  app.get("/admin/courses", { schema: doc({ tags, summary: "All courses with learner counts" }) }, async (req) => {
    requirePlatform(req, "admin");
    const rows = await db`SELECT c.id,
        (SELECT count(*)::int FROM course_enrolments e WHERE e.course_id = c.id) AS learners,
        (SELECT count(*)::int FROM course_badges b WHERE b.course_id = c.id AND b.revoked_at IS NULL) AS passed
      FROM courses c ORDER BY c.updated_at DESC`;
    const out = [];
    for (const r of rows) out.push({ ...courseView(await loadCourse(db, r.id)), learners: r.learners, passed: r.passed });
    return out;
  });

  app.post("/admin/courses", { schema: doc({ tags, summary: "Create a course (as a draft)", body: CourseSchema }) }, async (req, reply) => {
    const u = requirePlatform(req, "admin");
    const b = parse(CourseSchema, req.body);
    await checkRefs(db, b);
    const id = await db.begin(async (tx) => {
      const [c] = await tx`INSERT INTO courses (title, summary, industry, level, price_inr, cover_url, pass_mark, questions_drawn, time_limit_min, cert_catalog_id, created_by)
        VALUES (${b.title}, ${b.summary}, ${b.industry}, ${b.level}, ${b.priceInr}, ${b.coverUrl ?? null}, ${b.passMark}, ${b.questionsDrawn}, ${b.timeLimitMin}, ${b.certCatalogId ?? null}, ${u.id})
        RETURNING id`;
      if (b.roleIds.length) await tx`INSERT INTO course_roles ${tx([...new Set(b.roleIds)].map((role_id) => ({ course_id: c.id, role_id })))}`;
      if (b.skillIds.length) await tx`INSERT INTO course_skills ${tx([...new Set(b.skillIds)].map((skill_id) => ({ course_id: c.id, skill_id })))}`;
      await attachImages(tx, b.coverUrl);
      await audit(tx, u.id, "course.create", "course", c.id, null, b);
      return c.id as string;
    });
    reply.code(201);
    return { id };
  });

  app.get("/admin/courses/:id", { schema: doc({ tags, summary: "A course with chapters (full text) and the question bank with answers" }) }, async (req) => {
    requirePlatform(req, "admin");
    const c = await loadCourse(db, params(req.params));
    if (!c) throw notFound("Course");
    const chapters = await db`SELECT id, position, title, body, updated_at FROM course_chapters WHERE course_id = ${c.id} ORDER BY position`;
    const questions = await db`SELECT id, text, options, correct, chapter_id FROM course_questions WHERE course_id = ${c.id} ORDER BY created_at`;
    const [stats] = await db`SELECT
        (SELECT count(*)::int FROM course_enrolments WHERE course_id = ${c.id}) AS learners,
        (SELECT count(*)::int FROM course_enrolments WHERE course_id = ${c.id} AND chapters_done_at IS NOT NULL) AS finished_chapters,
        (SELECT count(*)::int FROM course_badges WHERE course_id = ${c.id} AND revoked_at IS NULL) AS passed,
        (SELECT round(avg(a.score))::int FROM course_exam_attempts a JOIN course_enrolments e ON e.id = a.enrolment_id WHERE e.course_id = ${c.id} AND a.submitted_at IS NOT NULL) AS average_score`;
    const badges = await db`SELECT b.id, b.issued_at, b.expires_at, b.score, b.verify_code, b.revoked_at, p.name, p.user_id
      FROM course_badges b JOIN employee_profiles p ON p.user_id = b.user_id WHERE b.course_id = ${c.id} ORDER BY b.issued_at DESC LIMIT 200`;
    return {
      ...courseView(c),
      questionCount: c.question_count,
      chapters: chapters.map((ch) => ({ id: ch.id, position: ch.position, title: ch.title, body: ch.body, updatedAt: ch.updated_at })),
      questions: questions.map((q) => ({ id: q.id, text: q.text, options: q.options, correct: q.correct, chapterId: q.chapter_id })),
      publishProblems: await publishProblems(db, c),
      stats: { learners: stats.learners, finishedChapters: stats.finished_chapters, passed: stats.passed, averageScore: stats.average_score },
      badges: badges.map((b) => ({ id: b.id, user: { id: b.user_id, name: b.name }, issuedAt: b.issued_at, expiresAt: b.expires_at, score: b.score, verifyCode: b.verify_code, revoked: !!b.revoked_at })),
    };
  });

  app.put("/admin/courses/:id", { schema: doc({ tags, summary: "Edit a course's details, price (0 = free) and exam settings", body: CourseSchema }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const b = parse(CourseSchema, req.body);
    await checkRefs(db, b);
    const before = await loadCourse(db, id);
    if (!before) throw notFound("Course");
    await db.begin(async (tx) => {
      await tx`UPDATE courses SET title = ${b.title}, summary = ${b.summary}, industry = ${b.industry}, level = ${b.level}, price_inr = ${b.priceInr},
        cover_url = ${b.coverUrl ?? null}, pass_mark = ${b.passMark}, questions_drawn = ${b.questionsDrawn}, time_limit_min = ${b.timeLimitMin},
        cert_catalog_id = ${b.certCatalogId ?? null}, updated_at = now() WHERE id = ${id}`;
      await tx`DELETE FROM course_roles WHERE course_id = ${id}`;
      if (b.roleIds.length) await tx`INSERT INTO course_roles ${tx([...new Set(b.roleIds)].map((role_id) => ({ course_id: id, role_id })))}`;
      await tx`DELETE FROM course_skills WHERE course_id = ${id}`;
      if (b.skillIds.length) await tx`INSERT INTO course_skills ${tx([...new Set(b.skillIds)].map((skill_id) => ({ course_id: id, skill_id })))}`;
      await attachImages(tx, b.coverUrl);
      await audit(tx, u.id, "course.update", "course", id, courseView(before), b);
    });
    if (before.status === "published") {
      const after = await loadCourse(db, id);
      const problems = await publishProblems(db, after);
      if (problems.length) {
        await db`UPDATE courses SET status = 'draft' WHERE id = ${id}`;
        return { ok: true, unpublished: true, problems };
      }
    }
    return { ok: true };
  });

  app.post("/admin/courses/:id/status", { schema: doc({ tags, summary: "Publish, unpublish (draft) or retire a course", body: CourseStatusSchema }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const { status } = parse(CourseStatusSchema, req.body);
    const c = await loadCourse(db, id);
    if (!c) throw notFound("Course");
    if (status === "published") {
      const problems = await publishProblems(db, c);
      if (problems.length) throw unprocessable(problems[0], problems.map((message) => ({ field: "course", message })));
    }
    await db`UPDATE courses SET status = ${status}, updated_at = now(), published_at = ${status === "published" ? db`coalesce(published_at, now())` : db`published_at`} WHERE id = ${id}`;
    await audit(db, u.id, `course.${status}`, "course", id, { status: c.status }, { status });
    return { ok: true };
  });

  app.delete("/admin/courses/:id", { schema: doc({ tags, summary: "Delete a draft course that nobody has enrolled in" }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const c = await loadCourse(db, id);
    if (!c) throw notFound("Course");
    const [e] = await db`SELECT 1 FROM course_enrolments WHERE course_id = ${id} LIMIT 1`;
    if (c.status !== "draft" || e) throw conflict("Only drafts with no learners can be deleted. Retire the course instead.");
    await db`DELETE FROM courses WHERE id = ${id}`;
    await audit(db, u.id, "course.delete", "course", id, courseView(c), null);
    return { ok: true };
  });

  // ---- Chapters --------------------------------------------------------------------------------
  app.post("/admin/courses/:id/chapters", { schema: doc({ tags, summary: "Add a chapter at the end", body: ChapterSchema }) }, async (req, reply) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const b = parse(ChapterSchema, req.body);
    const c = await loadCourse(db, id);
    if (!c) throw notFound("Course");
    if (c.chapter_count >= LIMITS.courseChaptersMax) throw conflict(`A course can have at most ${LIMITS.courseChaptersMax} chapters`);
    const [ch] = await db`INSERT INTO course_chapters (course_id, position, title, body)
      VALUES (${id}, (SELECT coalesce(max(position), 0) + 1 FROM course_chapters WHERE course_id = ${id}), ${b.title}, ${b.body}) RETURNING id, position`;
    await attachImages(db, b.body);
    await db`UPDATE courses SET updated_at = now() WHERE id = ${id}`;
    await audit(db, u.id, "course.chapter_add", "course", id, null, { chapterId: ch.id, title: b.title });
    reply.code(201);
    return { id: ch.id, position: ch.position };
  });

  app.put("/admin/courses/:id/chapters/:chapterId", { schema: doc({ tags, summary: "Edit a chapter", body: ChapterSchema }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const { id, chapterId } = parse(ChapterParams, req.params);
    const b = parse(ChapterSchema, req.body);
    const r = await db`UPDATE course_chapters SET title = ${b.title}, body = ${b.body}, updated_at = now() WHERE id = ${chapterId} AND course_id = ${id}`;
    if (!r.count) throw notFound("Chapter");
    await attachImages(db, b.body);
    await db`UPDATE courses SET updated_at = now() WHERE id = ${id}`;
    await audit(db, u.id, "course.chapter_edit", "course", id, null, { chapterId, title: b.title });
    return { ok: true };
  });

  app.delete("/admin/courses/:id/chapters/:chapterId", { schema: doc({ tags, summary: "Delete a chapter (later chapters move up)" }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const { id, chapterId } = parse(ChapterParams, req.params);
    await db.begin(async (tx) => {
      const [ch] = await tx`DELETE FROM course_chapters WHERE id = ${chapterId} AND course_id = ${id} RETURNING position, title`;
      if (!ch) throw notFound("Chapter");
      await tx`UPDATE course_chapters SET position = position - 1 WHERE course_id = ${id} AND position > ${ch.position}`;
      await audit(tx, u.id, "course.chapter_delete", "course", id, { chapterId, title: ch.title }, null);
    });
    return { ok: true };
  });

  app.put("/admin/courses/:id/chapter-order", { schema: doc({ tags, summary: "Reorder chapters (all chapter ids, in the new order)", body: ChapterOrderSchema }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const { chapterIds } = parse(ChapterOrderSchema, req.body);
    await db.begin(async (tx) => {
      const rows = await tx`SELECT id FROM course_chapters WHERE course_id = ${id}`;
      const have = new Set(rows.map((r) => r.id));
      if (rows.length !== chapterIds.length || new Set(chapterIds).size !== chapterIds.length || !chapterIds.every((c) => have.has(c))) {
        throw badRequest("Send every chapter of the course exactly once");
      }
      for (const [i, cid] of chapterIds.entries()) await tx`UPDATE course_chapters SET position = ${i + 1} WHERE id = ${cid}`;
      await audit(tx, u.id, "course.chapter_order", "course", id, null, { chapterIds });
    });
    return { ok: true };
  });

  // ---- Question bank -----------------------------------------------------------------------------
  async function chapterCheck(courseId: string, chapterId: string | null | undefined) {
    if (!chapterId) return;
    const [ch] = await db`SELECT 1 FROM course_chapters WHERE id = ${chapterId} AND course_id = ${courseId}`;
    if (!ch) throw badRequest("That chapter is not in this course");
  }
  app.post("/admin/courses/:id/questions", { schema: doc({ tags, summary: "Add an exam question (more than one correct answer = choose all that apply)", body: QuestionSchema }) }, async (req, reply) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const b = parse(QuestionSchema, req.body);
    if (!(await loadCourse(db, id))) throw notFound("Course");
    await chapterCheck(id, b.chapterId);
    const [q] = await db`INSERT INTO course_questions (course_id, chapter_id, text, options, correct)
      VALUES (${id}, ${b.chapterId ?? null}, ${b.text}, ${db.json(b.options)}, ${[...new Set(b.correct)].sort()}) RETURNING id`;
    await audit(db, u.id, "course.question_add", "course", id, null, { questionId: q.id });
    reply.code(201);
    return { id: q.id };
  });
  app.put("/admin/courses/:id/questions/:questionId", { schema: doc({ tags, summary: "Edit an exam question", body: QuestionSchema }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const { id, questionId } = parse(QuestionParams, req.params);
    const b = parse(QuestionSchema, req.body);
    await chapterCheck(id, b.chapterId);
    const r = await db`UPDATE course_questions SET text = ${b.text}, options = ${db.json(b.options)}, correct = ${[...new Set(b.correct)].sort()}, chapter_id = ${b.chapterId ?? null}
      WHERE id = ${questionId} AND course_id = ${id}`;
    if (!r.count) throw notFound("Question");
    await audit(db, u.id, "course.question_edit", "course", id, null, { questionId });
    return { ok: true };
  });
  app.delete("/admin/courses/:id/questions/:questionId", { schema: doc({ tags, summary: "Delete an exam question" }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const { id, questionId } = parse(QuestionParams, req.params);
    const r = await db`DELETE FROM course_questions WHERE id = ${questionId} AND course_id = ${id}`;
    if (!r.count) throw notFound("Question");
    await audit(db, u.id, "course.question_delete", "course", id, { questionId }, null);
    return { ok: true };
  });

  // ---- Images for chapters and covers ----------------------------------------------------------
  app.post("/admin/course-media", {
    schema: doc({ tags, summary: "Upload an image for a course chapter or cover (JPG, PNG or WebP, up to 10 MB)" }),
    bodyLimit: LIMITS.imageMaxBytes + 1024,
  }, async (req, reply) => {
    const u = requirePlatform(req, "admin");
    if (!isImageType(req.headers["content-type"]) || !Buffer.isBuffer(req.body) || !req.body.length) throw badRequest("Send a JPG, PNG or WebP image");
    const img = await storeImage(db, req.body, { purpose: "course_image", ownerId: u.id });
    reply.code(201);
    return img;
  });

  // ---- Access and badges -------------------------------------------------------------------------
  app.post("/admin/courses/:id/grant", { schema: doc({ tags, summary: "Give a person access to a course without payment (for testing paid courses, or support)", body: CourseGrantSchema }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const { email } = parse(CourseGrantSchema, req.body);
    const c = await loadCourse(db, id);
    if (!c || c.status !== "published") throw conflict("Publish the course first");
    const [user] = await db`SELECT id FROM users WHERE lower(email) = ${email} AND status = 'active'`;
    if (!user) throw notFound("Account");
    const [b] = await db`SELECT 1 FROM course_badges WHERE user_id = ${user.id} AND course_id = ${id} AND revoked_at IS NULL AND expires_at > now()`;
    if (b) throw conflict("This person has already passed this course");
    await enrol(db, user.id, id, "admin_grant");
    await audit(db, u.id, "course.grant", "course", id, null, { userId: user.id });
    return { ok: true };
  });

  app.post("/admin/course-badges/:id/revoke", { schema: doc({ tags, summary: "Revoke a badge (for example for cheating). Removes it from the profile.", body: BadgeRevokeSchema }) }, async (req) => {
    const u = requirePlatform(req, "admin");
    const id = params(req.params);
    const { reason } = parse(BadgeRevokeSchema, req.body);
    await db.begin(async (tx) => {
      const [b] = await tx`UPDATE course_badges SET revoked_at = now(), revoked_reason = ${reason} WHERE id = ${id} AND revoked_at IS NULL RETURNING *`;
      if (!b) throw notFound("Badge");
      await tx`DELETE FROM certifications WHERE course_badge_id = ${id}`;
      await audit(tx, u.id, "course.badge_revoke", "course_badge", id, null, { reason, userId: b.user_id });
    });
    return { ok: true };
  });
}
