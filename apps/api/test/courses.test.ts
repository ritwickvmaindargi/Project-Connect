import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Client, ids, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
let admin: Client;
beforeAll(async () => {
  ctx = await setup();
  T = await ids(ctx.sql);
  admin = await signup(ctx.app, ctx.sql, { name: "Platform Admin" });
  await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

/** Builds a published course: `chapters` chapters and `questions` questions whose correct answer is option 0. */
async function course(o: { price?: number; questions?: number; drawn?: number; chapters?: number; roleIds?: number[]; certCatalogId?: number | null; industry?: string } = {}) {
  const c = await admin.req("POST", "/admin/courses", {
    title: `Course ${Math.random().toString(36).slice(2, 7)}`, summary: "Learn things", industry: o.industry ?? "it", priceInr: o.price ?? 0,
    questionsDrawn: o.drawn ?? 4, timeLimitMin: 30, passMark: 70, roleIds: o.roleIds ?? [T.role], certCatalogId: o.certCatalogId ?? null,
  });
  expect(c.status).toBe(201);
  const id = c.body.id as string;
  for (let i = 1; i <= (o.chapters ?? 3); i++) expect((await admin.req("POST", `/admin/courses/${id}/chapters`, { title: `Chapter ${i}`, body: `## Part ${i}\n\nText` })).status).toBe(201);
  for (let i = 0; i < (o.questions ?? 4); i++) {
    expect((await admin.req("POST", `/admin/courses/${id}/questions`, { text: `Question ${i}?`, options: ["Right", "Wrong", "Also wrong"], correct: [0] })).status).toBe(201);
  }
  expect((await admin.req("POST", `/admin/courses/${id}/status`, { status: "published" })).status).toBe(200);
  return id;
}

async function learner(roleId = T.role) {
  const u = await signup(ctx.app, ctx.sql);
  await readyProfile(u, roleId, true);
  return u;
}

async function readAll(u: Client, id: string, n = 3) {
  for (let p = 1; p <= n; p++) expect((await u.req("POST", `/courses/${id}/chapters/${p}/done`)).status).toBe(200);
}

/** Answers every question in an attempt: right (option "Right") or all wrong. */
function answers(attempt: any, right: boolean) {
  return Object.fromEntries(attempt.questions.map((q: any) => [q.id, [q.options.findIndex((o: string) => (right ? o === "Right" : o === "Wrong"))]]));
}

describe("admin course editor (COU-28 to COU-31)", () => {
  it("only Platform Admins manage courses, and publishing needs chapters with content and enough questions", async () => {
    const user = await signup(ctx.app, ctx.sql);
    expect((await user.req("POST", "/admin/courses", { title: "Nope", industry: "it" })).status).toBe(403);
    const c = await admin.req("POST", "/admin/courses", { title: "Draft course", industry: "it", questionsDrawn: 2 });
    let r = await admin.req("POST", `/admin/courses/${c.body.id}/status`, { status: "published" });
    expect(r.status).toBe(422);
    const ch = await admin.req("POST", `/admin/courses/${c.body.id}/chapters`, { title: "Intro", body: "Hello ![pic](/api/media/00000000-0000-0000-0000-000000000000)" });
    await admin.req("POST", `/admin/courses/${c.body.id}/questions`, { text: "Only one?", options: ["a", "b"], correct: [1] });
    expect((await admin.req("POST", `/admin/courses/${c.body.id}/questions`, { text: "Bad key?", options: ["a", "b"], correct: [5] })).status).toBe(400);
    r = await admin.req("GET", `/admin/courses/${c.body.id}`);
    expect(r.body.publishProblems[0]).toMatch(/draws 2 questions but the bank has 1/);
    await admin.req("POST", `/admin/courses/${c.body.id}/questions`, { text: "Second?", options: ["a", "b", "c"], correct: [0, 2] });
    expect((await admin.req("POST", `/admin/courses/${c.body.id}/status`, { status: "published" })).status).toBe(200);
    // Drafts are hidden from learners; published courses show.
    expect((await user.req("GET", `/courses/${c.body.id}`)).status).toBe(200);
    const ch2 = await admin.req("POST", `/admin/courses/${c.body.id}/chapters`, { title: "Second", body: "More" });
    expect((await admin.req("PUT", `/admin/courses/${c.body.id}/chapter-order`, { chapterIds: [ch2.body.id, ch.body.id] })).status).toBe(200);
    expect((await user.req("GET", `/courses/${c.body.id}`)).body.chapters.map((x: any) => x.title)).toEqual(["Second", "Intro"]);
  });
});

describe("Courses tab (COU-01 to COU-05)", () => {
  it("suggests courses for my role, falls back to my industry, and lists all published courses", async () => {
    const forRole = await course({ roleIds: [T.role] });
    const otherRole = await course({ roleIds: [T.role2] });
    const u = await learner(T.role);
    let r = await u.req("GET", "/courses?view=suggested");
    const got = r.body.items.map((c: any) => c.id);
    expect(got).toContain(forRole);
    expect(got).not.toContain(otherRole);
    expect(r.body.fellBackToIndustry).toBe(false);
    // A role with no course falls back to the industry (COU-02).
    const [{ id: lonelyRole }] = await ctx.sql`SELECT id FROM roles WHERE industry = 'it' AND id NOT IN (SELECT role_id FROM course_roles) LIMIT 1`;
    const v = await learner(lonelyRole);
    await v.req("PATCH", "/me/profile", { industry: "it" });
    r = await v.req("GET", "/courses?view=suggested");
    expect(r.body.fellBackToIndustry).toBe(true);
    expect(r.body.items.map((c: any) => c.id)).toEqual(expect.arrayContaining([forRole, otherRole]));
    expect((await ctx.app.inject({ method: "GET", url: "/courses" })).statusCode).toBe(200); // anyone can browse all
  });
});

describe("learning and the exam (COU-15 to COU-22)", () => {
  it("free course: chapters in order, exam after the last chapter, pass gives a verified badge, certificate and profile entry", async () => {
    const id = await course();
    const u = await learner();
    // Chapter 1 is a free preview, even signed out; chapter 2 needs enrolment.
    expect((await ctx.app.inject({ method: "GET", url: `/courses/${id}/chapters/1` })).statusCode).toBe(200);
    expect((await u.req("GET", `/courses/${id}/chapters/2`)).status).toBe(403);
    expect((await u.req("POST", `/courses/${id}/enrol`)).status).toBe(201);
    // Chapters must be finished within 3 months of starting (Q14, Ritwick 21 Dec).
    const enr = (await u.req("GET", `/courses/${id}`)).body.enrolment;
    const months = (new Date(enr.accessUntil).getTime() - new Date(enr.enrolledAt).getTime()) / (30.44 * 86400000);
    expect(months).toBeGreaterThan(2.8);
    expect(months).toBeLessThan(3.2);
    expect((await u.req("GET", `/courses/${id}/chapters/2`)).status).toBe(403); // previous not done
    expect((await u.req("POST", `/courses/${id}/exam/start`)).body.error.code).toBe("chapters_not_done");
    await readAll(u, id);
    const page = (await u.req("GET", `/courses/${id}`)).body;
    expect(page.enrolment.status).toBe("exam_open");
    expect(new Date(page.enrolment.examClosesAt).getTime() - Date.now()).toBeGreaterThan(80 * 86400e3); // ~3 months

    const a = await u.req("POST", `/courses/${id}/exam/start`);
    expect(a.status).toBe(201);
    expect(a.body.questions).toHaveLength(4);
    expect(JSON.stringify(a.body)).not.toMatch(/correct/); // no answer key in the browser
    expect((await u.req("POST", `/courses/${id}/exam/start`)).body.error.code).toBe("attempt_open");
    const r = await u.req("POST", `/courses/${id}/exam/${a.body.id}/submit`, { answers: answers(a.body, true) });
    expect(r.body).toMatchObject({ passed: true, score: 100, band: "Distinction" });

    const me = (await u.req("GET", "/me")).body.profile;
    const cert = me.certifications.find((c: any) => c.course);
    expect(cert).toMatchObject({ selfDeclared: false, course: { courseId: id, band: "Distinction" } });
    const ver = await ctx.app.inject({ method: "GET", url: `/certificates/${r.body.badge.verifyCode}` });
    expect(JSON.parse(ver.body)).toMatchObject({ status: "active", course: { id } });
    const pdf = await ctx.app.inject({ method: "GET", url: `/certificates/${r.body.badge.verifyCode}/pdf` });
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
    expect((await u.req("GET", "/notifications")).body.map((n: any) => n.type)).toContain("course_result");
    expect((await u.req("GET", "/notifications")).body.find((n: any) => n.type === "course_result").celebrate).toBe("course_passed");

    // Share to feed (COU-24): an Achievement marked as a verified course; does not use a daily post.
    const s = await u.req("POST", `/me/course-badges/${r.body.badge.id}/share`, { note: "Done!" });
    expect(s.status).toBe(201);
    const post = (await u.req("GET", `/posts/${s.body.postId}`)).body;
    expect(post.achievement).toMatchObject({ kind: "certification", selfDeclared: false, verifiedCourse: true });
    expect((await u.req("POST", `/me/course-badges/${r.body.badge.id}/share`, {})).status).toBe(409);
    // Platform-verified entries cannot be edited by hand.
    expect((await u.req("PUT", `/me/certifications/${cert.id}`, { name: "Edited", issuer: "Me", issuedOn: "2020-01-01" })).status).toBe(409);
    expect((await u.req("POST", `/courses/${id}/enrol`)).status).toBe(409); // already passed
  });

  it("failing: score stays private, 24 hours between attempts, 3 included, then a retake pack; late answers do not count", async () => {
    const id = await course();
    const u = await learner();
    await u.req("POST", `/courses/${id}/enrol`);
    await readAll(u, id);
    const a1 = await u.req("POST", `/courses/${id}/exam/start`);
    const r1 = await u.req("POST", `/courses/${id}/exam/${a1.body.id}/submit`, { answers: answers(a1.body, false) });
    expect(r1.body).toMatchObject({ passed: false, score: 0, attemptsLeft: 2 });
    expect((await u.req("GET", "/me")).body.profile.certifications.some((c: any) => c.course)).toBe(false);
    expect((await u.req("POST", `/courses/${id}/exam/start`)).body.error.code).toBe("wait");
    const back = async () => {
      await ctx.sql`UPDATE course_enrolments SET enrolled_at = enrolled_at - interval '2 days' WHERE user_id = ${u.id} AND course_id = ${id}`;
      await ctx.sql`UPDATE course_exam_attempts SET started_at = started_at - interval '2 days', submitted_at = submitted_at - interval '2 days', due_at = due_at - interval '2 days'
      WHERE enrolment_id = (SELECT id FROM course_enrolments WHERE user_id = ${u.id} AND course_id = ${id})`;
    };
    await back();
    // Attempt 2 is left running past its timer: it is scored as submitted with no answers.
    const a2 = await u.req("POST", `/courses/${id}/exam/start`);
    await ctx.sql`UPDATE course_exam_attempts SET due_at = now() - interval '5 minutes' WHERE id = ${a2.body.id}`;
    const late = await u.req("POST", `/courses/${id}/exam/${a2.body.id}/submit`, { answers: answers(a2.body, true) });
    expect(late.body).toMatchObject({ passed: false, late: true });
    await back();
    const a3 = await u.req("POST", `/courses/${id}/exam/start`);
    await u.req("POST", `/courses/${id}/exam/${a3.body.id}/submit`, { answers: answers(a3.body, false) });
    await back();
    expect((await u.req("POST", `/courses/${id}/exam/start`)).body.error.code).toBe("no_attempts_left");
    expect((await u.req("POST", `/courses/${id}/retake-pack`)).status).toBe(200); // free course: free pack
    const a4 = await u.req("POST", `/courses/${id}/exam/start`);
    expect((await u.req("POST", `/courses/${id}/exam/${a4.body.id}/submit`, { answers: answers(a4.body, true) })).body.passed).toBe(true);
  });

  it("the exam window closes 3 months after the chapters, closing the content too; free courses can be restarted", async () => {
    const id = await course();
    const u = await learner();
    await u.req("POST", `/courses/${id}/enrol`);
    await readAll(u, id);
    await ctx.sql`UPDATE course_enrolments SET exam_closes_at = now() - interval '1 minute' WHERE user_id = ${u.id}`;
    expect((await u.req("GET", `/courses/${id}`)).body.enrolment.status).toBe("closed");
    expect((await u.req("GET", `/courses/${id}/chapters/2`)).status).toBe(403);
    expect((await u.req("POST", `/courses/${id}/exam/start`)).body.error.code).toBe("window_closed");
    expect((await u.req("POST", `/courses/${id}/enrol`)).status).toBe(201);
    expect((await u.req("GET", `/courses/${id}`)).body.enrolment).toMatchObject({ status: "in_progress", chaptersDone: 0 });
  });
});

describe("paid courses, grants, expiry and revocation", () => {
  it("paid checkout is not ready (402); an admin grant opens the course", async () => {
    const id = await course({ price: 999 });
    const u = await learner();
    const r = await u.req("POST", `/courses/${id}/enrol`);
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe("payments_not_ready");
    expect((await admin.req("POST", `/admin/courses/${id}/grant`, { email: (await ctx.sql`SELECT email FROM users WHERE id = ${u.id}`)[0].email })).status).toBe(200);
    expect((await u.req("GET", `/courses/${id}`)).body.enrolment.source).toBe("admin_grant");
  });

  it("a course linked to a must-have certification unlocks Apply (Q12), until the badge expires after 2 years", async () => {
    const [cat] = await ctx.sql`SELECT id FROM cert_catalog WHERE active ORDER BY id LIMIT 1`;
    const id = await course({ certCatalogId: cat.id });
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "coursejobs.test");
    const j = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(T.role, T.loc, { requiredCertIds: [cat.id] }));
    await owner.req("POST", `/jobs/${j.body.id}/publish`);
    const u = await learner();
    const missing = (await u.req("GET", `/jobs/${j.body.id}`)).body.viewerMissingCertifications;
    expect(missing[0]).toMatchObject({ id: cat.id, courseId: id }); // "Get this certification" points at the course
    await u.req("POST", `/courses/${id}/enrol`);
    await readAll(u, id);
    const a = await u.req("POST", `/courses/${id}/exam/start`);
    const pass = await u.req("POST", `/courses/${id}/exam/${a.body.id}/submit`, { answers: answers(a.body, true) });
    expect((await u.req("GET", `/jobs/${j.body.id}`)).body.viewerMissingCertifications).toEqual([]);

    // Two years on, the badge and the certification have expired.
    await ctx.sql`UPDATE course_badges SET expires_at = now() - interval '1 day' WHERE id = ${pass.body.badge.id}`;
    await ctx.sql`UPDATE certifications SET expires_on = current_date - 1 WHERE course_badge_id = ${pass.body.badge.id}`;
    expect((await u.req("GET", `/jobs/${j.body.id}`)).body.viewerMissingCertifications).toHaveLength(1);
    expect((await u.req("GET", `/courses/${id}`)).body.badge.status).toBe("expired");
    // Renewal (free course) reopens the exam; passing renews the badge for 2 more years.
    expect((await u.req("POST", `/courses/${id}/renew`)).status).toBe(200);
    const b = await u.req("POST", `/courses/${id}/exam/start`);
    expect((await u.req("POST", `/courses/${id}/exam/${b.body.id}/submit`, { answers: answers(b.body, true) })).body.passed).toBe(true);
    expect((await u.req("GET", `/jobs/${j.body.id}`)).body.viewerMissingCertifications).toEqual([]);
    expect((await u.req("GET", `/courses/${id}`)).body.badge.status).toBe("active");

    // An admin can revoke a badge: it leaves the profile and the certificate shows as revoked.
    expect((await admin.req("POST", `/admin/course-badges/${pass.body.badge.id}/revoke`, { reason: "Shared answers" })).status).toBe(200);
    expect((await u.req("GET", "/me")).body.profile.certifications.some((c: any) => c.course)).toBe(false);
    expect(JSON.parse((await ctx.app.inject({ method: "GET", url: `/certificates/${pass.body.badge.verifyCode}` })).body).status).toBe("revoked");
    expect((await u.req("POST", `/courses/${id}/enrol`)).status).toBe(403);
  });
});
