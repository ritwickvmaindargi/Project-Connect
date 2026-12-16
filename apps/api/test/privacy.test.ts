import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("Open to work privacy (EMP-06, acceptance criterion)", () => {
  it("hides Open to work from the current employer and the public, and shows it to other companies' recruiters", async () => {
    const cur = await verifiedCompany(ctx.app, ctx.sql, "current.test");
    const other = await verifiedCompany(ctx.app, ctx.sql, "other.test");
    const seeker = await signup(ctx.app, ctx.sql);
    const e = await seeker.req("POST", "/me/employment", { companyId: cur.companyId, title: "Analyst", employmentType: "full_time", startDate: "2022-01-01", isCurrent: true });
    await cur.owner.req("POST", `/companies/${cur.companyId}/employment/${e.body.id}/decision`, { action: "approve" });
    await seeker.req("PUT", "/me/open-to-work", { openToWork: true, roleIds: [1], locationIds: [1] });

    const curRecruiter = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, cur.owner, cur.companyId, "current.test", curRecruiter, "recruiter");
    const otherRecruiter = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, other.owner, other.companyId, "other.test", otherRecruiter, "recruiter");
    const plain = await signup(ctx.app, ctx.sql);

    const view = async (c: any) => (await c.req("GET", `/users/${seeker.id}`)).body.openToWork;
    expect(await view(seeker)).toMatchObject({ enabled: true });
    expect(await view(otherRecruiter)).toMatchObject({ enabled: true });
    expect(await view(other.owner)).toMatchObject({ enabled: true });
    expect(await view(cur.owner)).toBeNull();
    expect(await view(curRecruiter)).toBeNull();
    expect(await view(plain)).toBeNull();
    expect(JSON.parse((await ctx.app.inject({ method: "GET", url: `/users/${seeker.id}` })).body).openToWork).toBeNull();
    // Contact details are private by default (EMP-08).
    expect((await otherRecruiter.req("GET", `/users/${seeker.id}`)).body.contact).toBeNull();
  });
});
