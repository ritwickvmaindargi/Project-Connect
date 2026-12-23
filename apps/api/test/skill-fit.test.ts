import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "@connect/shared";
import { addMember, ids, setup, signup, validJob, verifiedCompany, type Client } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let member: Client;
let owner: Client;
let companyId: string;
let jobId: string;
let plainJobId: string;
let skill: Record<string, number>;

const publish = async (over: Record<string, unknown>) => {
  const I = await ids(ctx.sql);
  const d = await owner.req("POST", `/companies/${companyId}/jobs`, validJob(I.role, I.loc, over));
  expect((await owner.req("POST", `/jobs/${d.body.id}/publish`)).status).toBe(200);
  return d.body.id as string;
};
const names = (l: { name: string }[]) => l.map((s) => s.name);

beforeAll(async () => {
  ctx = await setup();
  const rows = await ctx.sql`SELECT id, name FROM skills WHERE name IN ('Java', 'Python', 'Kubernetes', 'AWS')`;
  skill = Object.fromEntries(rows.map((r) => [r.name, r.id]));
  ({ owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "fitco.com"));
  member = await signup(ctx.app, ctx.sql, { name: "Meera Member" });
  await member.req("PATCH", "/me/profile", { skillIds: [skill.Java, skill.Python] });
  jobId = await publish({ title: "Platform Engineer", skillIds: [skill.Java, skill.Kubernetes, skill.AWS] });
  plainJobId = await publish({ title: "No Skills Named" });
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("How well do I fit? (23 Dec, DECISIONS HF1-HF7)", () => {
  it("shows a member the job's skills they have and the ones they miss, on the job, in search and in saved jobs", async () => {
    const j = (await member.req("GET", `/jobs/${jobId}`)).body;
    expect(names(j.viewerFit.matched)).toEqual(["Java"]);
    expect(names(j.viewerFit.missing)).toEqual(["AWS", "Kubernetes"]);
    const hit = (await member.req("GET", "/jobs")).body.items.find((x: any) => x.id === jobId);
    expect(hit.viewerFit).toEqual(j.viewerFit);
    await member.req("PUT", `/me/saved-jobs/${jobId}`);
    expect((await member.req("GET", "/me/saved-jobs")).body[0].viewerFit).toEqual(j.viewerFit);
  });

  it("says nothing for jobs that name no skills", async () => {
    expect((await member.req("GET", `/jobs/${plainJobId}`)).body.viewerFit).toBeNull();
  });

  it("is only for members: not visitors, admins or the company's own recruiters", async () => {
    for (const url of [`/jobs/${jobId}`, "/jobs"]) {
      const b = JSON.parse((await ctx.app.inject({ method: "GET", url })).body);
      expect((b.items?.find((x: any) => x.id === jobId) ?? b).viewerFit).toBeNull();
    }
    const admin = await signup(ctx.app, ctx.sql, { name: "Platform Admin" });
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    expect((await admin.req("GET", `/jobs/${jobId}`)).body.viewerFit).toBeNull();
    expect((await admin.req("PUT", `/me/skills/${skill.AWS}`)).status).toBe(403);
    const rec = await signup(ctx.app, ctx.sql, { name: "Rec Ruiter" });
    await addMember(ctx.app, ctx.sql, owner, companyId, "fitco.com", rec, "recruiter");
    expect((await rec.req("GET", `/jobs/${jobId}`)).body.viewerFit).toBeNull();
  });

  it("adds a missing skill to the profile with one call, without touching the others", async () => {
    expect((await member.req("PUT", `/me/skills/${skill.AWS}`)).status).toBe(200);
    expect((await member.req("PUT", `/me/skills/${skill.AWS}`)).status).toBe(200); // twice is fine
    const me = (await member.req("GET", "/me")).body.profile;
    expect(names(me.skills)).toEqual(["AWS", "Java", "Python"]);
    expect(names((await member.req("GET", `/jobs/${jobId}`)).body.viewerFit.missing)).toEqual(["Kubernetes"]);
    expect((await member.req("PUT", "/me/skills/99999999")).status).toBe(404);
    expect((await member.req("PUT", "/me/skills/abc")).status).toBe(400);
  });

  it("keeps the limit on profile skills", async () => {
    const many = (await ctx.sql`SELECT id FROM skills WHERE active AND id <> ${skill.Kubernetes} ORDER BY id LIMIT ${LIMITS.skillsMax}`).map((r) => r.id);
    expect((await member.req("PATCH", "/me/profile", { skillIds: many })).status).toBe(200);
    expect((await member.req("PUT", `/me/skills/${skill.Kubernetes}`)).status).toBe(400);
  });
});
