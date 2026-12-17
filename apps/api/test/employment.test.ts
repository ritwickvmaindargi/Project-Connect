import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepEmployment } from "../src/sweeps.js";
import { setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const DAY = 864e5;
const entry = (companyId: string, over: Record<string, unknown> = {}) => ({ companyId, title: "Software Engineer", employmentType: "full_time", startDate: "2023-03-01", isCurrent: true, ...over });
const notifications = async (c: any) => (await c.req("GET", "/notifications")).body.map((n: any) => n.type);

describe("employment verification (VER)", () => {
  it("approval shows Verified on the profile and notifies the employee (acceptance criterion)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "v1.test");
    const emp = await signup(ctx.app, ctx.sql);
    const e = await emp.req("POST", "/me/employment", entry(companyId));
    expect(e.body.status).toBe("pending");
    expect(await notifications(owner)).toContain("employment_approval_requested");
    const queue = await owner.req("GET", `/companies/${companyId}/employment`);
    expect(queue.body.map((x: any) => x.id)).toContain(e.body.id);
    await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" });
    const pub = await ctx.app.inject({ method: "GET", url: `/users/${emp.id}` });
    expect(JSON.parse(pub.body).currentJob.status).toBe("verified");
    expect(await notifications(emp)).toContain("employment_approved");
    expect((await emp.req("GET", "/notifications/celebration")).body.celebrate).toBe("role_verified");
  });

  it("reminds on day 7 and shows Not verified by company after 14 days; the company can still approve", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "v2.test");
    const emp = await signup(ctx.app, ctx.sql);
    const e = await emp.req("POST", "/me/employment", entry(companyId));
    await sweepEmployment(ctx.sql, new Date(Date.now() + 7.1 * DAY));
    expect(await notifications(owner)).toContain("employment_reminder");
    await sweepEmployment(ctx.sql, new Date(Date.now() + 14.1 * DAY));
    const pub = JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${emp.id}` })).body);
    expect(pub.currentJob.status).toBe("not_verified");
    expect(await notifications(emp)).toContain("employment_not_verified");
    expect((await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" })).status).toBe(200);
    expect(JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${emp.id}` })).body).currentJob.status).toBe("verified");
  });

  it("hides rejected entries publicly and allows three resubmissions (VER-05)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "v3.test");
    const emp = await signup(ctx.app, ctx.sql);
    const e = await emp.req("POST", "/me/employment", entry(companyId));
    for (let i = 0; i < 3; i++) {
      await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "reject", reason: "Not on our records" });
      const pub = JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${emp.id}` })).body);
      expect(pub.experience).toHaveLength(0);
      const mine = await emp.req("GET", "/me");
      expect(mine.body.profile.experience[0].rejectionReason).toBe("Not on our records");
      expect((await emp.req("PUT", `/me/employment/${e.body.id}/resubmit`, { title: "SWE", employmentType: "full_time", startDate: "2023-03-01" })).status).toBe(200);
    }
    await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "reject", reason: "Still no" });
    expect((await emp.req("PUT", `/me/employment/${e.body.id}/resubmit`, { title: "SWE", employmentType: "full_time", startDate: "2023-03-01" })).status).toBe(400);
  });

  it("lets the company propose a correction that the employee accepts (VER-02)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "v4.test");
    const emp = await signup(ctx.app, ctx.sql);
    const e = await emp.req("POST", "/me/employment", entry(companyId, { title: "Senior Engineer" }));
    await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "correct", title: "Engineer II", startDate: "2023-04-01" });
    expect((await emp.req("POST", `/me/employment/${e.body.id}/correction`, { accept: true })).status).toBe(200);
    const me = await emp.req("GET", "/me");
    expect(me.body.profile.currentJob).toMatchObject({ title: "Engineer II", startDate: "2023-04-01", status: "verified" });
  });

  it("handles exits: request and approve, and a company-recorded exit that the employee disputes (VER-03)", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "v5.test");
    const a = await signup(ctx.app, ctx.sql);
    const ea = await a.req("POST", "/me/employment", entry(companyId));
    await owner.req("POST", `/companies/${companyId}/employment/${ea.body.id}/decision`, { action: "approve" });
    await a.req("POST", `/me/employment/${ea.body.id}/exit`, { endDate: "2026-11-30" });
    expect(await notifications(owner)).toContain("exit_requested");
    await owner.req("POST", `/companies/${companyId}/employment/${ea.body.id}/exit-decision`, { action: "approve" });
    const me = await a.req("GET", "/me");
    expect(me.body.profile.currentJob).toBeNull();
    expect(me.body.profile.experience[0]).toMatchObject({ exitStatus: "verified", endDate: "2026-11-30", isCurrent: false });

    const b = await signup(ctx.app, ctx.sql);
    const eb = await b.req("POST", "/me/employment", entry(companyId));
    await owner.req("POST", `/companies/${companyId}/employment/${eb.body.id}/decision`, { action: "approve" });
    await owner.req("POST", `/companies/${companyId}/employment/${eb.body.id}/record-exit`, { endDate: "2026-10-01" });
    expect(await notifications(b)).toContain("exit_recorded");
    expect((await b.req("POST", `/me/employment/${eb.body.id}/exit-dispute`, { reason: "I still work here" })).status).toBe(200);
    // The company withdraws its recorded exit.
    await owner.req("POST", `/companies/${companyId}/employment/${eb.body.id}/exit-decision`, { action: "reject", reason: "Recorded by mistake" });
    expect((await b.req("GET", "/me")).body.profile.currentJob.status).toBe("verified");
  });

  it("ends an unanswered exit as Ended, not verified by company after 14 days", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "v6.test");
    const a = await signup(ctx.app, ctx.sql);
    const e = await a.req("POST", "/me/employment", entry(companyId));
    await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" });
    await a.req("POST", `/me/employment/${e.body.id}/exit`, { endDate: "2026-12-01" });
    await sweepEmployment(ctx.sql, new Date(Date.now() + 14.1 * DAY));
    const exp = (await a.req("GET", "/me")).body.profile.experience[0];
    expect(exp).toMatchObject({ exitStatus: "not_verified", isCurrent: false, endDate: "2026-12-01" });
  });

  it("keeps an audit trail of every change (VER-07) and blocks self-approval", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "v7.test");
    const emp = await signup(ctx.app, ctx.sql);
    const e = await emp.req("POST", "/me/employment", entry(companyId));
    await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "reject", reason: "Wrong dates" });
    await emp.req("PUT", `/me/employment/${e.body.id}/resubmit`, { title: "Software Engineer", employmentType: "full_time", startDate: "2023-05-01" });
    await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" });
    const trail = await emp.req("GET", `/companies/${companyId}/employment/${e.body.id}/audit`);
    expect(trail.body.map((t: any) => t.action)).toEqual(["entry.create", "entry.reject", "entry.resubmit", "entry.approve"]);
    const ownEntry = (await owner.req("GET", "/me")).body.profile.experience[0].id;
    expect((await owner.req("POST", `/companies/${companyId}/employment/${ownEntry}/decision`, { action: "approve" })).status).toBe(403);
  });
});
