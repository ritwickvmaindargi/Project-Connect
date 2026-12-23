import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ids, lastEmail, readyProfile, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let T: Awaited<ReturnType<typeof ids>>;
let k8s: number, react: number, python: number;
beforeAll(async () => {
  ctx = await setup();
  T = await ids(ctx.sql);
  const id = async (name: string) => (await ctx.sql`SELECT id FROM skills WHERE name = ${name}`)[0].id as number;
  [k8s, react, python] = await Promise.all(["Kubernetes", "React", "Python"].map(id));
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

async function openJob(domain: string, skillIds: number[]) {
  const { owner } = await verifiedCompany(ctx.app, ctx.sql, domain);
  const [m] = await ctx.sql`SELECT company_id FROM company_members WHERE user_id = ${owner.id}`;
  const j = await owner.req("POST", `/companies/${m.company_id}/jobs`, validJob(T.role, T.loc, { skillIds }));
  const p = await owner.req("POST", `/jobs/${j.body.id}/publish`);
  if (p.status !== 200) throw new Error(JSON.stringify(p.body));
  return { owner, jobId: j.body.id as string };
}
async function apply(jobId: string) {
  const a = await signup(ctx.app, ctx.sql, { fresher: true });
  await readyProfile(a, T.role, true);
  const r = await a.req("POST", `/jobs/${jobId}/apply`, {});
  expect(r.status).toBe(201);
  return { a, appId: r.body.id as string };
}
async function course(title: string, skillIds: number[], status = "published", price = 0) {
  const [c] = await ctx.sql`INSERT INTO courses (title, industry, status, price_inr, published_at) VALUES (${title}, 'it', ${status}, ${price}, now()) RETURNING id`;
  for (const s of skillIds) await ctx.sql`INSERT INTO course_skills (course_id, skill_id) VALUES (${c.id}, ${s})`;
  return c.id as string;
}

describe("a reason with every rejection (RJ1-RJ8)", () => {
  it("refuses a rejection without a valid reason, and leaves the application open", async () => {
    const { owner, jobId } = await openJob("rj1.test", [k8s, react]);
    const { a, appId } = await apply(jobId);
    const reject = (body: object) => owner.req("POST", `/applications/${appId}/status`, { status: "rejected", ...body });
    for (const body of [{}, { reason: "nope" }, { reason: "missing_skills" }, { reason: "needs_experience", skillIds: [k8s] },
      { reason: "missing_skills", skillIds: [python] }, // not on the job
      { reason: "interview" }]) { // never reached interview
      const r = await reject(body);
      expect([400, 422], JSON.stringify(body)).toContain(r.status);
    }
    expect((await owner.req("POST", `/jobs/${jobId}/applications/bulk-reject`, { applicationIds: [appId] })).status).toBeGreaterThanOrEqual(400);
    expect((await owner.req("POST", `/applications/${appId}/status`, { status: "shortlisted", reason: "closer_match" })).status).toBeGreaterThanOrEqual(400);
    expect((await a.req("GET", "/me/applications")).body[0]).toMatchObject({ status: "applied", rejection: null });
  });

  it("tells the applicant the reason and the missing skills, and suggests a course that teaches them", async () => {
    const { owner, jobId } = await openJob("rj2.test", [k8s, react]);
    const { a, appId } = await apply(jobId);
    const good = await course("Kubernetes basics", [k8s]);
    await course("Kubernetes draft", [k8s], "draft");
    await course("Python basics", [python]);
    const passed = await course("Kubernetes already passed", [k8s]);
    await ctx.sql`INSERT INTO course_badges (user_id, course_id, expires_at, score, verify_code) VALUES (${a.id}, ${passed}, now() + interval '1 year', 90, 'RJTESTCODE')`;

    expect((await owner.req("POST", `/applications/${appId}/status`, { status: "rejected", reason: "missing_skills", skillIds: [k8s, react] })).status).toBe(200);

    const mine = (await a.req("GET", "/me/applications")).body[0];
    expect(mine.status).toBe("rejected");
    expect(mine.rejection).toEqual({
      reason: "missing_skills", skills: [{ id: k8s, name: "Kubernetes" }, { id: react, name: "React" }],
      courses: [{ id: good, title: "Kubernetes basics", priceInr: 0, skills: ["Kubernetes"] }],
    });
    expect((await a.req("GET", `/jobs/${jobId}`)).body.myApplications[0].rejection).toEqual(mine.rejection);
    const n = (await a.req("GET", "/notifications")).body.find((x: any) => x.type === "application_status_changed");
    expect(n.text).toContain("was not successful this time");
    expect(n.text).toContain("Skills to work on: Kubernetes, React.");
    expect(n.text).toContain('"Kubernetes basics"');
    expect((await lastEmail(ctx.sql, a.email))!.body).toContain("Skills to work on: Kubernetes, React.");

    // Recruiters see the reason, without the applicant's course suggestions.
    const seen = (await owner.req("GET", `/applications/${appId}`)).body;
    expect(seen.rejection.reason).toBe("missing_skills");
    expect(seen.rejection.courses).toBeUndefined();
  });

  it("gives everyone in a bulk rejection the chosen reason", async () => {
    const { owner, jobId } = await openJob("rj3.test", []);
    const one = await apply(jobId);
    const two = await apply(jobId);
    // A job that lists no skills may name any skill.
    const r = await owner.req("POST", `/jobs/${jobId}/applications/bulk-reject`, { applicationIds: [one.appId, two.appId], reason: "missing_skills", skillIds: [python, python] });
    expect(r.body.rejected).toBe(2);
    for (const { a } of [one, two]) {
      const rej = (await a.req("GET", "/me/applications")).body[0].rejection;
      expect(rej.skills.map((s: any) => s.name)).toEqual(["Python"]);
      expect(rej.courses.map((c: any) => c.title)).toEqual(["Python basics"]);
    }
    const list = (await owner.req("GET", `/jobs/${jobId}/applications?status=rejected`)).body.items;
    expect(list.every((x: any) => x.rejection.reason === "missing_skills")).toBe(true);
  });

  it("allows the interview reason after an interview, and shows older rejections without a reason", async () => {
    const { owner, jobId } = await openJob("rj4.test", [k8s]);
    const { a, appId } = await apply(jobId);
    await owner.req("POST", `/applications/${appId}/status`, { status: "interview" });
    expect((await owner.req("POST", `/applications/${appId}/status`, { status: "rejected", reason: "interview" })).status).toBe(200);
    expect((await a.req("GET", "/me/applications")).body[0].rejection).toEqual({ reason: "interview", skills: [], courses: [] });
    await ctx.sql`UPDATE applications SET rejection_reason = NULL WHERE id = ${appId}`;
    expect((await a.req("GET", "/me/applications")).body[0]).toMatchObject({ status: "rejected", rejection: null });
  });

  it("lets admins set the skills a course teaches", async () => {
    const admin = await signup(ctx.app, ctx.sql);
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    const c = await admin.req("POST", "/admin/courses", { title: "React basics", industry: "it", skillIds: [react] });
    expect(c.status).toBe(201);
    const get = async () => (await admin.req("GET", `/admin/courses/${c.body.id}`)).body.skills.map((s: any) => s.name);
    expect(await get()).toEqual(["React"]);
    await admin.req("PUT", `/admin/courses/${c.body.id}`, { title: "React basics", industry: "it", skillIds: [python] });
    expect(await get()).toEqual(["Python"]);
    expect((await admin.req("PUT", `/admin/courses/${c.body.id}`, { title: "React basics", industry: "it", skillIds: [999999] })).status).toBe(400);
  });
});
