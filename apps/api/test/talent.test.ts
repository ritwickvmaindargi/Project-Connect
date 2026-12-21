import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "@connect/shared";
import { addMember, ids, setup, signup, validJob, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const NOTE = "Hi! We liked your profile and would love to talk about a backend role with our team.";

/** A working person with a past job of `years` years at `companyId`, Open to work for the given role and location. */
async function seeker(opts: { name: string; roleId: number; locId: number; years?: number; stage?: "working" | "fresher" | "student" }) {
  const s = await signup(ctx.app, ctx.sql, { name: opts.name, fresher: opts.stage === "fresher" });
  if (opts.stage === "student") await s.req("PATCH", "/me/profile", { careerStage: "student" });
  await s.req("PATCH", "/me/profile", { headline: `${opts.name} headline`, primaryRoleId: opts.roleId });
  if (opts.years) {
    // A finished job elsewhere, written directly: verification is not what these tests are about.
    const [co] = await ctx.sql`SELECT id FROM companies ORDER BY created_at LIMIT 1`;
    const start = new Date(Date.now() - opts.years * 365.25 * 864e5 - 864e5).toISOString().slice(0, 10);
    await ctx.sql`INSERT INTO employment_entries (user_id, company_id, title, employment_type, start_date, end_date, is_current, status)
      VALUES (${s.id}, ${co.id}, 'Engineer', 'full_time', ${start}, current_date, false, 'verified')`;
  }
  const r = await s.req("PUT", "/me/open-to-work", { openToWork: true, roleIds: [opts.roleId], locationIds: [opts.locId] });
  expect(r.status).toBe(200);
  return s;
}

describe("Find candidates (19 Dec)", () => {
  it("lets Owners, Admins and Recruiters of a verified company search Open to work people with filters, and invite them", async () => {
    const t = await ids(ctx.sql);
    const hiring = await verifiedCompany(ctx.app, ctx.sql, "hiring.test");
    const current = await verifiedCompany(ctx.app, ctx.sql, "currentco.test");
    const recruiter = await signup(ctx.app, ctx.sql, { name: "Rita Recruiter" });
    await addMember(ctx.app, ctx.sql, hiring.owner, hiring.companyId, "hiring.test", recruiter, "recruiter");
    const editor = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, hiring.owner, hiring.companyId, "hiring.test", editor, "content_editor");

    const senior = await seeker({ name: "Sana Senior", roleId: t.role, locId: t.loc, years: 7 });
    const junior = await seeker({ name: "Jay Junior", roleId: t.role, locId: t.loc, years: 1 });
    const fresher = await seeker({ name: "Fia Fresher", roleId: t.role, locId: t.loc, stage: "fresher" });
    const pune = await seeker({ name: "Pia Pune", roleId: t.role2, locId: t.loc2, years: 3 });
    const closed = await signup(ctx.app, ctx.sql, { name: "Not Looking" });
    await closed.req("PATCH", "/me/profile", { primaryRoleId: t.role });

    // Someone who works at the recruiter's own company never shows up (D10), even when Open to work.
    const colleague = await seeker({ name: "Cara Colleague", roleId: t.role, locId: t.loc });
    const e = await colleague.req("POST", "/me/employment", { companyId: hiring.companyId, title: "Dev", employmentType: "full_time", startDate: "2024-01-01", isCurrent: true });
    await hiring.owner.req("POST", `/companies/${hiring.companyId}/employment/${e.body.id}/decision`, { action: "approve" });

    // Certification filter: Sana has the AWS one (catalogued), Jay has an expired one.
    const [aws] = await ctx.sql`SELECT id, name, issuer FROM cert_catalog ORDER BY id LIMIT 1`;
    await senior.req("POST", "/me/certifications", { catalogId: aws.id, name: aws.name, issuer: aws.issuer, issuedOn: "2025-01-01" });
    await ctx.sql`INSERT INTO certifications (user_id, catalog_id, name, issuer, issued_on, expires_on) VALUES (${junior.id}, ${aws.id}, ${aws.name}, ${aws.issuer}, '2020-01-01', '2021-01-01')`;

    const search = (c: any, q: string) => c.req("GET", `/talent/candidates?companyId=${hiring.companyId}&${q}`);
    const names = (r: any) => r.body.items.map((i: any) => i.name).sort();

    // A region is required.
    expect((await search(recruiter, "")).status).toBe(400);

    const all = await search(recruiter, `locationId=${t.loc}`);
    expect(all.status).toBe(200);
    expect(names(all)).toEqual(["Fia Fresher", "Jay Junior", "Sana Senior"]);
    const sana = all.body.items.find((i: any) => i.name === "Sana Senior");
    expect(sana.experienceYears).toBeGreaterThanOrEqual(7);
    expect(sana.certifications[0]).toMatchObject({ name: aws.name });
    expect(sana).not.toHaveProperty("contact");

    expect(names(await search(recruiter, "country=IN"))).toEqual(["Fia Fresher", "Jay Junior", "Pia Pune", "Sana Senior"]);
    expect(names(await search(recruiter, `country=IN&roleId=${t.role2}`))).toEqual(["Pia Pune"]);
    expect(names(await search(recruiter, `locationId=${t.loc}&certIds=${aws.id}`))).toEqual(["Sana Senior"]);
    expect(names(await search(recruiter, `locationId=${t.loc}&level=senior`))).toEqual(["Sana Senior"]);
    expect(names(await search(recruiter, `locationId=${t.loc}&level=entry`))).toEqual(["Jay Junior"]);
    expect(names(await search(recruiter, `locationId=${t.loc}&level=fresher`))).toEqual(["Fia Fresher"]);
    expect(names(await search(recruiter, `country=IN&level=mid`))).toEqual(["Pia Pune"]);
    expect(names(await search(recruiter, `country=IN&q=sana`))).toEqual(["Sana Senior"]);

    // The owner sees the same; content editors and outsiders cannot search.
    expect((await search(hiring.owner, `locationId=${t.loc}`)).body.total).toBe(3);
    expect((await search(editor, `locationId=${t.loc}`)).status).toBe(403);
    expect((await search(senior, `locationId=${t.loc}`)).status).toBe(403);

    // The other company sees Cara (she does not work there).
    const otherSearch = await current.owner.req("GET", `/talent/candidates?companyId=${current.companyId}&locationId=${t.loc}`);
    expect(otherSearch.body.items.map((i: any) => i.name)).toContain("Cara Colleague");

    // Invite, with one of the company's open jobs attached.
    const job = await hiring.owner.req("POST", `/companies/${hiring.companyId}/jobs`, validJob(t.role, t.loc));
    await hiring.owner.req("POST", `/jobs/${job.body.id}/publish`);
    const inv = await recruiter.req("POST", "/talent/invites", { companyId: hiring.companyId, candidateId: senior.id, jobId: job.body.id, message: NOTE });
    expect(inv.status).toBe(201);
    // Only one open invite per company and person.
    expect((await hiring.owner.req("POST", "/talent/invites", { companyId: hiring.companyId, candidateId: senior.id, message: NOTE })).status).toBe(409);
    // Not for people who are not Open to work, nor for the company's own staff.
    expect((await recruiter.req("POST", "/talent/invites", { companyId: hiring.companyId, candidateId: closed.id, message: NOTE })).status).toBe(403);
    expect((await recruiter.req("POST", "/talent/invites", { companyId: hiring.companyId, candidateId: colleague.id, message: NOTE })).status).toBe(403);
    expect((await recruiter.req("POST", "/talent/invites", { companyId: hiring.companyId, candidateId: junior.id, message: "hi" })).status).toBe(400);

    // The search shows it was sent.
    const after = await search(recruiter, `locationId=${t.loc}&certIds=${aws.id}`);
    expect(after.body.items[0].invite).toMatchObject({ status: "pending" });

    // The candidate gets a celebratory notification and sees the invite.
    const [n] = await ctx.sql`SELECT payload FROM notifications WHERE user_id = ${senior.id} AND type = 'interview_invite'`;
    expect(n.payload).toMatchObject({ link: "/invites", celebrate: "interview" });
    const mine = await senior.req("GET", "/me/invites");
    expect(mine.body[0]).toMatchObject({ status: "pending", message: NOTE, job: { title: "Backend Engineer" }, invitedBy: "Rita Recruiter" });

    // Contact details are shared only after accepting.
    let list = await recruiter.req("GET", `/companies/${hiring.companyId}/invites`);
    expect(list.body[0].contact).toBeNull();
    expect((await junior.req("POST", `/me/invites/${inv.body.id}/answer`, { accept: true })).status).toBe(404);
    expect((await senior.req("POST", `/me/invites/${inv.body.id}/answer`, { accept: true, reply: "Happy to talk!" })).status).toBe(200);
    expect((await senior.req("POST", `/me/invites/${inv.body.id}/answer`, { accept: false })).status).toBe(409);
    list = await recruiter.req("GET", `/companies/${hiring.companyId}/invites`);
    expect(list.body[0]).toMatchObject({ status: "accepted", reply: "Happy to talk!", contact: { email: senior.email } });
    const [ans] = await ctx.sql`SELECT payload FROM notifications WHERE user_id = ${recruiter.id} AND type = 'interview_invite_answered'`;
    expect(ans.payload.text).toContain("accepted");
  });

  it("respects declines, expiry, withdrawals and the daily limit", async () => {
    const t = await ids(ctx.sql);
    const co = await verifiedCompany(ctx.app, ctx.sql, "limits.test");
    const a = await seeker({ name: "Ana", roleId: t.role, locId: t.loc });
    const b = await seeker({ name: "Ben", roleId: t.role, locId: t.loc });
    const send = (id: string) => co.owner.req("POST", "/talent/invites", { companyId: co.companyId, candidateId: id, message: NOTE });

    // Decline: the company waits before inviting again.
    const i1 = await send(a.id);
    await a.req("POST", `/me/invites/${i1.body.id}/answer`, { accept: false });
    expect((await send(a.id)).status).toBe(409);
    await ctx.sql`UPDATE interview_invites SET answered_at = now() - make_interval(days => ${LIMITS.reinviteAfterDays + 1}) WHERE id = ${i1.body.id}`;
    const i2 = await send(a.id);
    expect(i2.status).toBe(201);

    // Expiry: an unanswered invite lapses and can no longer be answered, and a new one may be sent.
    await ctx.sql`UPDATE interview_invites SET expires_at = now() - interval '1 minute' WHERE id = ${i2.body.id}`;
    expect((await a.req("GET", "/me/invites")).body[0].status).toBe("expired");
    expect((await a.req("POST", `/me/invites/${i2.body.id}/answer`, { accept: true })).status).toBe(409);

    // Withdraw: hidden from the candidate.
    const i3 = await send(b.id);
    expect((await co.owner.req("POST", `/companies/${co.companyId}/invites/${i3.body.id}/withdraw`)).status).toBe(200);
    expect((await b.req("GET", "/me/invites")).body).toHaveLength(0);

    // Blocking the company stops search results and invites.
    expect((await b.req("POST", "/blocks", { targetType: "company", targetId: co.companyId, kind: "block" })).status).toBe(200);
    const s = await co.owner.req("GET", `/talent/candidates?companyId=${co.companyId}&locationId=${t.loc}`);
    expect(s.body.items.map((i: any) => i.name)).not.toContain("Ben");
    expect((await send(b.id)).status).toBe(403);

    // Daily limit per recruiter.
    const q = await co.owner.req("GET", `/talent/quota?companyId=${co.companyId}`);
    expect(q.body).toMatchObject({ limit: LIMITS.invitesPerDay });
    await ctx.sql`INSERT INTO interview_invites (company_id, candidate_id, invited_by, message, status, expires_at)
      SELECT ${co.companyId}, ${a.id}, ${co.owner.id}, 'filler', 'withdrawn', now() FROM generate_series(1, ${LIMITS.invitesPerDay})`;
    const c = await seeker({ name: "Cy", roleId: t.role, locId: t.loc });
    expect((await send(c.id)).status).toBe(429);
  });

  it("does not let unverified companies search", async () => {
    const t = await ids(ctx.sql);
    const owner = await signup(ctx.app, ctx.sql);
    const c = await owner.req("POST", "/companies", { name: "Unv", type: "company", industry: "it", sizeBand: "1-10", website: "https://unv.test", domain: "unv.test", yourTitle: "Founder", yourStartDate: "2020-01-01" });
    expect((await owner.req("GET", `/talent/candidates?companyId=${c.body.id}&locationId=${t.loc}`)).status).toBe(403);
  });
});
