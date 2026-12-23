import type { FastifyInstance } from "fastify";
import { randomInt } from "node:crypto";
import { z } from "zod";
import {
  BadgeShareSchema, CourseListSchema, ExamSubmitSchema, LIMITS, scoreBand,
} from "@connect/shared";
import { requireUser, requireVerified, type AuthUser } from "../lib/auth.js";
import { HttpError, conflict, forbidden, notFound } from "../lib/errors.js";
import { notify } from "../lib/notify.js";
import { assertCleanText, assertNoPersonalVideo } from "../lib/posts.js";
import { doc, params, parse } from "../lib/validate.js";
import type { Db, Sql } from "../db/index.js";
import { certificatePdf } from "../lib/certificate.js";

const tags = ["courses"];

/** Paid checkout waits for the payment gateway decision (Q2). Admins can grant access meanwhile. */
const paymentsNotReady = () => new HttpError(402, "payments_not_ready", "Checkout for paid courses is coming soon.");

const PositionParams = z.object({ id: z.string().uuid(), position: z.coerce.number().int().min(1).max(LIMITS.courseChaptersMax) });
const AttemptParams = z.object({ id: z.string().uuid(), attemptId: z.string().uuid() });
const CodeParams = z.object({ code: z.string().regex(/^[A-Z0-9]{6,16}$/) });

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const newVerifyCode = () => Array.from({ length: 10 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

export async function loadCourse(db: Db, id: string) {
  const [c] = await db`
    SELECT c.*, cc.name AS cert_name, cc.issuer AS cert_issuer,
      (SELECT count(*)::int FROM course_chapters ch WHERE ch.course_id = c.id) AS chapter_count,
      (SELECT count(*)::int FROM course_questions q WHERE q.course_id = c.id) AS question_count,
      (SELECT coalesce(json_agg(json_build_object('id', r.id, 'name', r.name) ORDER BY r.name), '[]') FROM course_roles cr JOIN roles r ON r.id = cr.role_id WHERE cr.course_id = c.id) AS roles,
      (SELECT coalesce(json_agg(json_build_object('id', s.id, 'name', s.name) ORDER BY s.name), '[]') FROM course_skills cs JOIN skills s ON s.id = cs.skill_id WHERE cs.course_id = c.id) AS skills
    FROM courses c LEFT JOIN cert_catalog cc ON cc.id = c.cert_catalog_id WHERE c.id = ${id}`;
  return c ?? null;
}

export function courseView(c: any) {
  return {
    id: c.id,
    title: c.title,
    summary: c.summary,
    industry: c.industry,
    level: c.level,
    priceInr: c.price_inr,
    free: c.price_inr === 0,
    coverUrl: c.cover_url,
    status: c.status,
    passMark: c.pass_mark,
    questionsDrawn: c.questions_drawn,
    timeLimitMin: c.time_limit_min,
    chapterCount: c.chapter_count,
    roles: c.roles ?? [],
    skills: c.skills ?? [],
    certification: c.cert_catalog_id ? { id: c.cert_catalog_id, name: c.cert_name, issuer: c.cert_issuer } : null,
    publishedAt: c.published_at,
  };
}

/** Where a learner stands. Times come from the database clock so tests can move them by editing rows. */
async function enrolmentState(db: Db, userId: string, course: any) {
  const [e] = await db`
    SELECT e.*, now() AS now,
      (SELECT count(*)::int FROM course_progress p JOIN course_chapters ch ON ch.id = p.chapter_id WHERE p.enrolment_id = e.id) AS done_count,
      (SELECT coalesce(array_agg(ch.position ORDER BY ch.position), '{}') FROM course_progress p JOIN course_chapters ch ON ch.id = p.chapter_id WHERE p.enrolment_id = e.id) AS done_positions
    FROM course_enrolments e WHERE e.user_id = ${userId} AND e.course_id = ${course.id}`;
  const [b] = await db`SELECT *, now() > expires_at AS expired FROM course_badges WHERE user_id = ${userId} AND course_id = ${course.id}`;
  const badge = b ? { id: b.id, issuedAt: b.issued_at, expiresAt: b.expires_at, score: b.score, band: scoreBand(b.score), verifyCode: b.verify_code,
    status: b.revoked_at ? "revoked" : b.expired ? "expired" : "active" } : null;
  if (!e) return { enrolment: null, badge, row: null };
  const now: Date = e.now;
  const accessUntil: Date = e.chapters_done_at ? e.exam_closes_at : e.finish_by;
  const open = now < accessUntil;
  const passedThisRound = !!e.passed_at;
  const status = passedThisRound ? "passed" : !open ? "closed" : e.chapters_done_at ? "exam_open" : "in_progress";
  return {
    row: e,
    badge,
    enrolment: {
      status, // in_progress | exam_open | passed | closed
      source: e.source,
      enrolledAt: e.enrolled_at,
      accessUntil,
      contentOpen: open,
      chaptersDone: e.done_count,
      donePositions: e.done_positions as number[],
      chaptersDoneAt: e.chapters_done_at,
      examClosesAt: e.exam_closes_at,
      passedAt: e.passed_at,
    },
  };
}

/** An attempt left open past its timer (closed tab, lost connection) is scored as submitted with no answers. */
async function closeStaleAttempts(db: Db, enrolmentId: string) {
  await db`UPDATE course_exam_attempts SET submitted_at = due_at, answers = '{}'::jsonb, score = 0, passed = false
    WHERE enrolment_id = ${enrolmentId} AND submitted_at IS NULL AND now() > due_at + make_interval(secs => ${LIMITS.courseExamGraceSeconds})`;
}

async function examState(db: Db, e: any, course: any) {
  await closeStaleAttempts(db, e.id);
  const attempts = await db`SELECT id, started_at, due_at, submitted_at, score, passed FROM course_exam_attempts
    WHERE enrolment_id = ${e.id} AND started_at >= ${e.enrolled_at} ORDER BY started_at`;
  const [{ now }] = await db`SELECT now() AS now`;
  const used = attempts.length;
  const open = attempts.find((a) => !a.submitted_at) ?? null;
  const last = [...attempts].reverse().find((a) => a.submitted_at) ?? null;
  const waitUntil = last && !last.passed ? new Date(new Date(last.submitted_at).getTime() + LIMITS.courseRetakeWaitHours * 3600e3) : null;
  let blocked: string | null = null;
  if (e.passed_at) blocked = "passed";
  else if (!e.chapters_done_at) blocked = "chapters_not_done";
  else if (now >= e.exam_closes_at) blocked = "window_closed";
  else if (open) blocked = "attempt_open";
  else if (used >= e.attempts_allowed) blocked = "no_attempts_left";
  else if (waitUntil && now < waitUntil) blocked = "wait";
  return {
    canStart: !blocked,
    blocked,
    attemptsUsed: used,
    attemptsAllowed: e.attempts_allowed,
    attemptsLeft: Math.max(0, e.attempts_allowed - used),
    nextAttemptAt: blocked === "wait" ? waitUntil : null,
    closesAt: e.exam_closes_at,
    openAttemptId: open?.id ?? null,
    history: attempts.filter((a) => a.submitted_at).map((a) => ({ id: a.id, submittedAt: a.submitted_at, score: a.score, passed: a.passed })),
    questions: Math.min(course.questions_drawn, course.question_count),
    timeLimitMin: course.time_limit_min,
    passMark: course.pass_mark,
    retakePackPriceInr: Math.round((course.price_inr * LIMITS.courseRetakePackPercent) / 100),
  };
}

async function publishedCourse(db: Db, id: string) {
  const c = await loadCourse(db, id);
  if (!c || c.status === "draft") throw notFound("Course");
  return c;
}

async function requireEnrolment(db: Db, u: AuthUser, course: any) {
  const st = await enrolmentState(db, u.id, course);
  if (!st.row) throw forbidden("Enrol in this course first");
  return st as typeof st & { row: any; enrolment: NonNullable<typeof st.enrolment> };
}

/** Questions as the learner sees them: no answer key, options in this attempt's order. */
async function attemptQuestions(db: Db, attempt: any) {
  const items: { id: string; order: number[] }[] = attempt.questions;
  const rows = await db`SELECT id, text, options, correct FROM course_questions WHERE id = ANY(${items.map((i) => i.id)}::uuid[])`;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return items.filter((i) => byId.has(i.id)).map((i) => {
    const q = byId.get(i.id)!;
    return { id: q.id, text: q.text, options: i.order.map((k) => (q.options as string[])[k]), multiple: (q.correct as number[]).length > 1 };
  });
}

/** Passing issues (or renews) the badge and the matching platform-verified certification on the profile. */
async function issueBadge(db: Db, userId: string, course: any, score: number) {
  const [badge] = await db`
    INSERT INTO course_badges (user_id, course_id, expires_at, score, verify_code)
    VALUES (${userId}, ${course.id}, now() + make_interval(years => ${LIMITS.courseBadgeYears}), ${score}, ${newVerifyCode()})
    ON CONFLICT (user_id, course_id) DO UPDATE SET issued_at = now(), expires_at = EXCLUDED.expires_at, score = EXCLUDED.score
    RETURNING *`;
  const name = course.cert_catalog_id ? course.cert_name : course.title;
  const issuer = course.cert_catalog_id ? course.cert_issuer : "Cohort courses";
  await db`
    INSERT INTO certifications (user_id, catalog_id, name, issuer, issued_on, expires_on, credential_ref, course_badge_id)
    VALUES (${userId}, ${course.cert_catalog_id}, ${name}, ${issuer}, ${badge.issued_at}::date, ${badge.expires_at}::date, ${`/certificates/${badge.verify_code}`}, ${badge.id})
    ON CONFLICT (course_badge_id) DO UPDATE SET issued_on = EXCLUDED.issued_on, expires_on = EXCLUDED.expires_on, catalog_id = EXCLUDED.catalog_id, name = EXCLUDED.name, issuer = EXCLUDED.issuer`;
  return badge;
}

export default async function courseRoutes(app: FastifyInstance) {
  const db = app.db;

  // ---- Catalogue (COU-01 to COU-05) ----------------------------------------------------------
  app.get("/courses", { schema: doc({ tags, summary: "Courses: suggested for my role, all published, or mine", query: CourseListSchema, auth: false }) }, async (req) => {
    const q = parse(CourseListSchema, req.query);
    const u = req.user;
    if (q.view !== "all" && !u) throw new HttpError(401, "unauthorized", "Please sign in");
    let roleFilter = db`true`;
    let fellBack = false;
    if (q.view === "suggested" && u) {
      // COU-02: courses for my primary role; if none, courses for my industry.
      const [p] = await db`SELECT primary_role_id, industry FROM employee_profiles WHERE user_id = ${u.id}`;
      const [hit] = p?.primary_role_id
        ? await db`SELECT 1 FROM course_roles cr JOIN courses c ON c.id = cr.course_id WHERE cr.role_id = ${p.primary_role_id} AND c.status = 'published' LIMIT 1`
        : [];
      if (hit) roleFilter = db`EXISTS (SELECT 1 FROM course_roles cr WHERE cr.course_id = c.id AND cr.role_id = ${p.primary_role_id})`;
      else if (p?.industry) { roleFilter = db`c.industry = ${p.industry}`; fellBack = true; }
      else fellBack = true;
    }
    const mine = q.view === "mine" && u;
    const rows = await db`
      SELECT c.id FROM courses c
      WHERE ${mine ? db`EXISTS (SELECT 1 FROM course_enrolments e WHERE e.course_id = c.id AND e.user_id = ${u!.id}) AND c.status <> 'draft'` : db`c.status = 'published'`}
        AND ${roleFilter}
        ${q.industry ? db`AND c.industry = ${q.industry}` : db``}
        ${q.level ? db`AND c.level = ${q.level}` : db``}
        ${q.price === "free" ? db`AND c.price_inr = 0` : q.price === "paid" ? db`AND c.price_inr > 0` : db``}
        ${q.q ? db`AND (c.title ILIKE ${"%" + q.q + "%"} OR c.summary ILIKE ${"%" + q.q + "%"})` : db``}
      ORDER BY c.published_at DESC NULLS LAST LIMIT 200`;
    const items = [];
    for (const r of rows) {
      const c = await loadCourse(db, r.id);
      const st = u ? await enrolmentState(db, u.id, c) : null;
      items.push({ ...courseView(c), enrolment: st?.enrolment ?? null, badge: st?.badge ?? null });
    }
    return { items, fellBackToIndustry: q.view === "suggested" ? fellBack : undefined };
  });

  app.get("/courses/:id", { schema: doc({ tags, summary: "A course with its chapter list, my progress, exam state and badge", auth: false }) }, async (req) => {
    const c = await publishedCourse(db, params(req.params));
    const chapters = await db`SELECT id, position, title FROM course_chapters WHERE course_id = ${c.id} ORDER BY position`;
    const u = req.user;
    const st = u ? await enrolmentState(db, u.id, c) : null;
    const done = new Set(st?.enrolment?.donePositions ?? []);
    const open = !!st?.enrolment?.contentOpen;
    return {
      ...courseView(c),
      chapters: chapters.map((ch, i) => ({
        position: ch.position, title: ch.title, done: done.has(ch.position),
        // Chapters open in order (COU-15); the first is a free preview (COU-08).
        unlocked: ch.position === 1 || (open && (i === 0 || done.has(chapters[i - 1].position))),
      })),
      enrolment: st?.enrolment ?? null,
      badge: st?.badge ?? null,
      exam: st?.row ? await examState(db, st.row, c) : null,
      paymentsReady: false,
    };
  });

  // ---- Enrol (COU-10, COU-14) ----------------------------------------------------------------
  app.post("/courses/:id/enrol", { schema: doc({ tags, summary: "Start a course. Free courses open at once; paid checkout is not ready yet (402)." }) }, async (req, reply) => {
    const u = requireVerified(req);
    const c = await publishedCourse(db, params(req.params));
    if (c.status !== "published") throw conflict("This course is no longer offered");
    const st = await enrolmentState(db, u.id, c);
    if (st.badge?.status === "revoked") throw forbidden("Your badge for this course was revoked. Contact support.");
    if (st.badge?.status === "active") throw conflict("You have already passed this course");
    if (st.badge?.status === "expired") throw conflict("Your badge has expired. Renew it from the course page.");
    if (st.enrolment && st.enrolment.status !== "closed") throw conflict("You are already enrolled");
    if (c.price_inr > 0) throw paymentsNotReady();
    await enrol(db, u.id, c.id, "free");
    reply.code(201);
    return { ok: true };
  });

  // ---- Chapters (COU-07, COU-08, COU-15) -----------------------------------------------------
  app.get("/courses/:id/chapters/:position", { schema: doc({ tags, summary: "Read a chapter. Chapter 1 is a free preview; others need an open enrolment and the previous chapter done.", auth: false }) }, async (req) => {
    const { id, position } = parse(PositionParams, req.params);
    const c = await publishedCourse(db, id);
    const chapters = await db`SELECT id, position, title, body FROM course_chapters WHERE course_id = ${c.id} ORDER BY position`;
    const idx = chapters.findIndex((ch) => ch.position === position);
    if (idx < 0) throw notFound("Chapter");
    const st = req.user ? await enrolmentState(db, req.user.id, c) : null;
    const done = new Set(st?.enrolment?.donePositions ?? []);
    const open = !!st?.enrolment?.contentOpen;
    if (idx > 0) {
      if (!req.user) throw new HttpError(401, "unauthorized", "Please sign in");
      if (!st?.enrolment) throw forbidden("Enrol in this course to read this chapter");
      if (!open) throw forbidden("Your access to this course has ended");
      if (!done.has(chapters[idx - 1].position)) throw forbidden("Finish the previous chapter first");
    }
    const ch = chapters[idx];
    return {
      course: { id: c.id, title: c.title },
      position: ch.position, title: ch.title, body: ch.body, total: chapters.length,
      done: done.has(ch.position), enrolled: open,
      nextPosition: chapters[idx + 1]?.position ?? null,
      previousPosition: chapters[idx - 1]?.position ?? null,
    };
  });

  app.post("/courses/:id/chapters/:position/done", { schema: doc({ tags, summary: "Mark a chapter done (the Next chapter button). The last one opens the exam for 3 months." }) }, async (req) => {
    const u = requireUser(req);
    const { id, position } = parse(PositionParams, req.params);
    const c = await publishedCourse(db, id);
    const st = await requireEnrolment(db, u, c);
    if (!st.enrolment.contentOpen) throw forbidden("Your access to this course has ended");
    const chapters = await db`SELECT id, position FROM course_chapters WHERE course_id = ${c.id} ORDER BY position`;
    const idx = chapters.findIndex((ch) => ch.position === position);
    if (idx < 0) throw notFound("Chapter");
    const done = new Set(st.enrolment.donePositions);
    if (idx > 0 && !done.has(chapters[idx - 1].position)) throw forbidden("Finish the previous chapter first");
    return db.begin(async (tx) => {
      await tx`INSERT INTO course_progress (enrolment_id, chapter_id) VALUES (${st.row.id}, ${chapters[idx].id}) ON CONFLICT DO NOTHING`;
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM course_progress p JOIN course_chapters ch ON ch.id = p.chapter_id WHERE p.enrolment_id = ${st.row.id}`;
      let examOpened = false;
      if (n >= chapters.length && !st.row.chapters_done_at) {
        await tx`UPDATE course_enrolments SET chapters_done_at = now(), exam_closes_at = now() + make_interval(months => ${LIMITS.courseExamWindowMonths}) WHERE id = ${st.row.id}`;
        examOpened = true;
      }
      return { ok: true, nextPosition: chapters[idx + 1]?.position ?? null, examOpened };
    });
  });

  // ---- Exam (COU-17 to COU-21) ---------------------------------------------------------------
  app.get("/courses/:id/exam", { schema: doc({ tags, summary: "My exam state; includes the open attempt's questions if one is running" }) }, async (req) => {
    const u = requireUser(req);
    const c = await publishedCourse(db, params(req.params));
    const st = await requireEnrolment(db, u, c);
    const ex = await examState(db, st.row, c);
    let attempt = null;
    if (ex.openAttemptId) {
      const [a] = await db`SELECT * FROM course_exam_attempts WHERE id = ${ex.openAttemptId}`;
      attempt = { id: a.id, dueAt: a.due_at, questions: await attemptQuestions(db, a) };
    }
    return { course: { id: c.id, title: c.title, priceInr: c.price_inr }, ...ex, attempt, badge: st.badge };
  });

  app.post("/courses/:id/exam/start", { schema: doc({ tags, summary: "Start a timed exam attempt. Questions are drawn at random from the bank." }) }, async (req, reply) => {
    const u = requireUser(req);
    const c = await publishedCourse(db, params(req.params));
    const st = await requireEnrolment(db, u, c);
    const ex = await examState(db, st.row, c);
    if (!ex.canStart) {
      const msg: Record<string, string> = {
        passed: "You have already passed this exam",
        chapters_not_done: "Finish all chapters to open the exam",
        window_closed: "The exam window has closed",
        attempt_open: "You already have an attempt running",
        no_attempts_left: "No attempts left. Buy a retake pack to try again.",
        wait: "You can try again 24 hours after your last attempt",
      };
      throw new HttpError(409, ex.blocked!, msg[ex.blocked!] ?? "The exam is not available");
    }
    const bank = await db`SELECT id, options FROM course_questions WHERE course_id = ${c.id}`;
    if (!bank.length) throw conflict("This exam has no questions yet");
    const picked = shuffle(bank).slice(0, c.questions_drawn).map((q) => ({ id: q.id, order: shuffle((q.options as string[]).map((_, i) => i)) }));
    // The timer never runs past the exam window.
    const [a] = await db`INSERT INTO course_exam_attempts (enrolment_id, due_at, questions)
      VALUES (${st.row.id}, least(now() + make_interval(mins => ${c.time_limit_min}), ${st.row.exam_closes_at}::timestamptz), ${db.json(picked as any)})
      RETURNING *`;
    reply.code(201);
    return { id: a.id, dueAt: a.due_at, startedAt: a.started_at, questions: await attemptQuestions(db, a) };
  });

  app.post("/courses/:id/exam/:attemptId/submit", { schema: doc({ tags, summary: "Submit answers. Scored on the server; a pass issues the badge and certificate.", body: ExamSubmitSchema }) }, async (req) => {
    const u = requireUser(req);
    const { id, attemptId } = parse(AttemptParams, req.params);
    const b = parse(ExamSubmitSchema, req.body);
    const c = await publishedCourse(db, id);
    const st = await requireEnrolment(db, u, c);
    const result = await db.begin(async (tx) => {
      const [a] = await tx`SELECT *, now() > due_at + make_interval(secs => ${LIMITS.courseExamGraceSeconds}) AS late
        FROM course_exam_attempts WHERE id = ${attemptId} AND enrolment_id = ${st.row.id} FOR UPDATE`;
      if (!a) throw notFound("Attempt");
      if (a.submitted_at) throw conflict("This attempt was already submitted");
      const items: { id: string; order: number[] }[] = a.questions;
      const qs = await tx`SELECT id, correct, chapter_id FROM course_questions WHERE id = ANY(${items.map((i) => i.id)}::uuid[])`;
      const byId = new Map(qs.map((q) => [q.id, q]));
      // Answers after the timer (plus a short grace for slow networks) are not counted.
      const answers = a.late ? {} : b.answers;
      let right = 0;
      const weak = new Set<string>();
      for (const it of items) {
        const q = byId.get(it.id);
        if (!q) continue;
        const chosen = [...new Set((answers[it.id] ?? []).map((shown) => it.order[shown]).filter((x) => x !== undefined))].sort();
        const correct = [...(q.correct as number[])].sort();
        if (chosen.length === correct.length && chosen.every((x, i) => x === correct[i])) right++;
        else if (q.chapter_id) weak.add(q.chapter_id);
      }
      const total = items.length || 1;
      const score = Math.round((right * 100) / total);
      const passed = score >= c.pass_mark;
      await tx`UPDATE course_exam_attempts SET submitted_at = least(now(), due_at), answers = ${tx.json(answers as any)}, score = ${score}, passed = ${passed} WHERE id = ${a.id}`;
      let badge = null;
      if (passed) {
        await tx`UPDATE course_enrolments SET passed_at = now() WHERE id = ${st.row.id}`;
        badge = await issueBadge(tx, u.id, c, score);
      }
      const weakChapters = weak.size ? await tx`SELECT position, title FROM course_chapters WHERE id = ANY(${[...weak]}::uuid[]) ORDER BY position` : [];
      return { score, passed, late: a.late as boolean, correct: right, total: items.length, band: passed ? scoreBand(score) : null,
        weakChapters, badge: badge ? { id: badge.id, verifyCode: badge.verify_code, expiresAt: badge.expires_at } : null };
    });
    await notify(db, [u.id], "course_result", {
      text: result.passed ? `You passed "${c.title}" with ${result.score}%. Your badge and certificate are ready.` : `Your exam result for "${c.title}": ${result.score}%. The pass mark is ${c.pass_mark}%.`,
      link: `/courses/${c.id}`,
      ...(result.passed ? { celebrate: "course_passed" as const } : {}),
    });
    const ex = await examState(db, (await enrolmentState(db, u.id, c)).row, c);
    return { ...result, passMark: c.pass_mark, attemptsLeft: ex.attemptsLeft, nextAttemptAt: ex.nextAttemptAt };
  });

  // ---- Retake pack (Q5) and renewal (Q6, Q13) -------------------------------------------------
  app.post("/courses/:id/retake-pack", { schema: doc({ tags, summary: "Add 3 exam attempts after all are used (25% of the course price; free for free courses)" }) }, async (req) => {
    const u = requireVerified(req);
    const c = await publishedCourse(db, params(req.params));
    const st = await requireEnrolment(db, u, c);
    const ex = await examState(db, st.row, c);
    if (ex.blocked !== "no_attempts_left") throw conflict("You can buy a retake pack only after using all your attempts, while the exam window is open");
    if (c.price_inr > 0) throw paymentsNotReady();
    await db`UPDATE course_enrolments SET attempts_allowed = attempts_allowed + ${LIMITS.courseRetakePackAttempts} WHERE id = ${st.row.id}`;
    return { ok: true };
  });

  app.post("/courses/:id/renew", { schema: doc({ tags, summary: "Renew an expired badge (or one expiring within 60 days): reopens the chapters and exam for 3 months" }) }, async (req) => {
    const u = requireVerified(req);
    const c = await publishedCourse(db, params(req.params));
    const [b] = await db`SELECT *, expires_at < now() + interval '60 days' AS renewable FROM course_badges WHERE user_id = ${u.id} AND course_id = ${c.id}`;
    if (!b || b.revoked_at) throw conflict("There is no badge to renew");
    if (!b.renewable) throw conflict("You can renew from 60 days before your badge expires");
    if (c.price_inr > 0) throw paymentsNotReady();
    await db`UPDATE course_enrolments SET source = 'renewal', enrolled_at = now(), passed_at = NULL, attempts_allowed = ${LIMITS.courseAttemptsIncluded},
      chapters_done_at = now(), exam_closes_at = now() + make_interval(months => ${LIMITS.courseExamWindowMonths}),
      finish_by = now() + make_interval(months => ${LIMITS.courseFinishMonths})
      WHERE user_id = ${u.id} AND course_id = ${c.id}`;
    return { ok: true };
  });

  // ---- Badge: share to feed (COU-24) ---------------------------------------------------------
  app.post("/me/course-badges/:id/share", { schema: doc({ tags, summary: "Post my course badge to the feed as an Achievement (does not count toward the daily limit)", body: BadgeShareSchema }) }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(BadgeShareSchema, req.body);
    const [cert] = await db`SELECT ce.id FROM certifications ce JOIN course_badges cb ON cb.id = ce.course_badge_id
      WHERE cb.id = ${params(req.params)} AND cb.user_id = ${u.id} AND cb.revoked_at IS NULL`;
    if (!cert) throw notFound("Badge");
    const [dup] = await db`SELECT id FROM posts WHERE certification_id = ${cert.id} AND status = 'published' AND published_at > now() - interval '1 day'`;
    if (dup) throw conflict("You already shared this badge");
    assertNoPersonalVideo([{ field: "note", text: b.note }]);
    await assertCleanText(db, u.id, [{ field: "note", text: b.note }], "achievement");
    const [p] = await db`INSERT INTO posts (type, author_user_id, body, certification_id, published_at) VALUES ('achievement', ${u.id}, ${b.note ?? ""}, ${cert.id}, now()) RETURNING id`;
    reply.code(201);
    return { postId: p.id };
  });

  // ---- Certificates (COU-26) -----------------------------------------------------------------
  async function certificate(code: string) {
    const [r] = await db`
      SELECT cb.*, now() > cb.expires_at AS expired, c.title AS course_title, c.id AS course_id, p.name AS holder_name, p.user_id
      FROM course_badges cb JOIN courses c ON c.id = cb.course_id JOIN employee_profiles p ON p.user_id = cb.user_id JOIN users u ON u.id = cb.user_id
      WHERE cb.verify_code = ${code} AND u.status <> 'deleted'`;
    if (!r) throw notFound("Certificate");
    return r;
  }
  app.get("/certificates/:code", { schema: doc({ tags, summary: "Public check of a course certificate", auth: false }) }, async (req) => {
    const r = await certificate(parse(CodeParams, req.params).code);
    return {
      code: r.verify_code, holder: { id: r.user_id, name: r.holder_name }, course: { id: r.course_id, title: r.course_title },
      issuedAt: r.issued_at, expiresAt: r.expires_at, band: scoreBand(r.score),
      status: r.revoked_at ? "revoked" : r.expired ? "expired" : "active",
    };
  });
  app.get("/certificates/:code/pdf", { schema: doc({ tags, summary: "Download the certificate as a PDF", auth: false }) }, async (req, reply) => {
    const r = await certificate(parse(CodeParams, req.params).code);
    if (r.revoked_at) throw new HttpError(410, "revoked", "This certificate was revoked");
    const pdf = await certificatePdf({ name: r.holder_name, course: r.course_title, band: scoreBand(r.score), issuedAt: r.issued_at, expiresAt: r.expires_at, code: r.verify_code });
    reply.header("content-type", "application/pdf").header("content-disposition", `attachment; filename="certificate-${r.verify_code}.pdf"`);
    return reply.send(Buffer.from(pdf));
  });
}

/** Creates or restarts an enrolment (a new round after the window closed keeps the old attempts as history). */
export async function enrol(db: Sql, userId: string, courseId: string, source: "free" | "purchase" | "admin_grant") {
  await db.begin(async (tx) => {
    const [e] = await tx`
      INSERT INTO course_enrolments (user_id, course_id, source, finish_by, attempts_allowed)
      VALUES (${userId}, ${courseId}, ${source}, now() + make_interval(months => ${LIMITS.courseFinishMonths}), ${LIMITS.courseAttemptsIncluded})
      ON CONFLICT (user_id, course_id) DO UPDATE SET source = EXCLUDED.source, enrolled_at = now(), finish_by = EXCLUDED.finish_by,
        chapters_done_at = NULL, exam_closes_at = NULL, passed_at = NULL, attempts_allowed = EXCLUDED.attempts_allowed
      RETURNING id`;
    await tx`DELETE FROM course_progress WHERE enrolment_id = ${e.id}`;
  });
}

