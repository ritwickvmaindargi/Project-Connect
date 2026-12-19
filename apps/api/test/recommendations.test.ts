import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Client, setup, signup, verifiedCompany } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

const types = async (c: Client) => (await c.req("GET", "/notifications")).body.map((n: any) => n.type);
const TEXT = "Asha is one of the most careful engineers I have worked with. She owned our payments service end to end.";

/** Adds a job at the company and has the owner approve it (verified work history). */
async function job(owner: Client, user: Client, companyId: string, startDate: string, endDate?: string, approve = true) {
  const e = await user.req("POST", "/me/employment", {
    companyId, title: "Engineer", employmentType: "full_time", startDate, ...(endDate ? { endDate, isCurrent: false } : { isCurrent: true }),
  });
  if (e.status !== 201) throw new Error(JSON.stringify(e.body));
  if (approve) {
    const d = await owner.req("POST", `/companies/${companyId}/employment/${e.body.id}/decision`, { action: "approve" });
    if (d.status !== 200) throw new Error(JSON.stringify(d.body));
  }
  return e.body.id as string;
}

describe("recommendations between colleagues (17 Dec)", () => {
  it("only people who share verified work history can ask for or write one", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "recco.test");
    const asha = await signup(ctx.app, ctx.sql, { name: "Asha Writer" });
    const ravi = await signup(ctx.app, ctx.sql, { name: "Ravi Reader" });
    const later = await signup(ctx.app, ctx.sql, { name: "Lata Later" });
    const pending = await signup(ctx.app, ctx.sql, { name: "Pia Pending" });
    const stranger = await signup(ctx.app, ctx.sql, { name: "Stan Stranger" });
    await job(owner, asha, companyId, "2021-01-01");
    await job(owner, ravi, companyId, "2019-06-01", "2022-03-31"); // overlaps Asha for 2021 to early 2022
    await job(owner, later, companyId, "2015-01-01", "2018-12-31"); // left before Asha joined: no overlap
    await job(owner, pending, companyId, "2021-01-01", undefined, false); // not verified

    const col = (await asha.req("GET", "/me/recommendation-colleagues")).body;
    const ids = col.map((c: any) => c.id);
    expect(ids).toContain(ravi.id);
    expect(ids).toContain(owner.id); // the founder has worked there since 2020
    expect(ids).not.toContain(later.id);
    expect(ids).not.toContain(pending.id);
    expect(ids).not.toContain(stranger.id);
    expect(col.find((c: any) => c.id === ravi.id).companies).toEqual([{ id: companyId, name: "RECCO" }]);

    for (const other of [later, pending, stranger]) {
      const w = await asha.req("POST", "/recommendations", { recipientId: other.id, relationship: "same_team", body: TEXT });
      expect(w.status).toBe(403);
      expect(w.body.error.code).toBe("no_shared_work_history");
      expect((await asha.req("POST", "/recommendations/requests", { userId: other.id })).status).toBe(403);
    }
    expect((await asha.req("POST", "/recommendations", { recipientId: asha.id, relationship: "same_team", body: TEXT })).status).toBe(400);
    // Too short.
    expect((await asha.req("POST", "/recommendations", { recipientId: ravi.id, relationship: "same_team", body: "Great guy" })).status).toBe(400);

    // Profile tells the viewer whether they worked together.
    expect((await asha.req("GET", `/users/${ravi.id}`)).body.viewerRecommendation).toMatchObject({ workedTogether: true, given: false });
    expect((await asha.req("GET", `/users/${stranger.id}`)).body.viewerRecommendation).toMatchObject({ workedTogether: false });
  });

  it("ask, write, decline; the writer can edit and delete", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "askco.test");
    const asker = await signup(ctx.app, ctx.sql, { name: "Ann Asker" });
    const writer = await signup(ctx.app, ctx.sql, { name: "Wes Writer" });
    await job(owner, asker, companyId, "2022-01-01");
    await job(owner, writer, companyId, "2022-06-01");

    const rq = await asker.req("POST", "/recommendations/requests", { userId: writer.id, message: "Could you write about the billing project?" });
    expect(rq.status).toBe(201);
    expect((await asker.req("POST", "/recommendations/requests", { userId: writer.id })).status).toBe(409); // one open request at a time
    expect(await types(writer)).toContain("recommendation_requested");
    const mine = (await writer.req("GET", "/me/recommendations")).body;
    expect(mine.requestsToMe).toHaveLength(1);
    expect(mine.requestsToMe[0]).toMatchObject({ userId: asker.id, companyId, message: "Could you write about the billing project?" });
    expect((await asker.req("GET", `/users/${writer.id}`)).body.viewerRecommendation).toMatchObject({ asked: true });
    expect((await writer.req("GET", `/users/${asker.id}`)).body.viewerRecommendation.theirRequestId).toBe(rq.body.id);

    // Writing answers the request.
    const w = await writer.req("POST", "/recommendations", { recipientId: asker.id, relationship: "managed", body: TEXT, requestId: rq.body.id });
    expect(w.status).toBe(201);
    expect(await types(asker)).toContain("recommendation_received");
    expect((await writer.req("GET", "/me/recommendations")).body.requestsToMe).toHaveLength(0);
    expect((await writer.req("POST", "/recommendations", { recipientId: asker.id, relationship: "managed", body: TEXT })).status).toBe(409);
    expect((await asker.req("POST", "/recommendations/requests", { userId: writer.id })).status).toBe(409); // already has one

    const got = (await asker.req("GET", "/me/recommendations")).body.received;
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ author: { id: writer.id, name: "Wes Writer" }, company: { id: companyId }, relationship: "managed", highlighted: false });
    expect((await writer.req("GET", "/me/recommendations")).body.given[0].recipient.id).toBe(asker.id);

    // Only the writer edits or deletes.
    expect((await asker.req("PATCH", `/recommendations/${w.body.id}`, { body: TEXT + " Edited by someone else." })).status).toBe(404);
    expect((await writer.req("PATCH", `/recommendations/${w.body.id}`, { body: TEXT + " Also a great mentor." })).status).toBe(200);
    expect((await asker.req("GET", `/users/${asker.id}/recommendations`)).body[0].body).toMatch(/great mentor/);
    expect((await asker.req("DELETE", `/recommendations/${w.body.id}`)).status).toBe(404);
    expect((await writer.req("DELETE", `/recommendations/${w.body.id}`)).status).toBe(200);
    expect((await asker.req("GET", `/users/${asker.id}`)).body.recommendations).toBe(0);

    // Declining.
    const rq2 = await writer.req("POST", "/recommendations/requests", { userId: asker.id });
    expect((await writer.req("POST", `/recommendations/requests/${rq2.body.id}/decline`)).status).toBe(404); // not mine to decline
    expect((await asker.req("POST", `/recommendations/requests/${rq2.body.id}/decline`)).status).toBe(200);
    expect((await asker.req("GET", "/me/recommendations")).body.requestsToMe).toHaveLength(0);
    expect((await writer.req("GET", "/me/recommendations")).body.myRequests[0].status).toBe("declined");
    expect((await writer.req("DELETE", `/recommendations/requests/${rq2.body.id}`)).status).toBe(200);
  });

  it("the receiver highlights up to 4 on their profile and can hide any; the count shows next to followers", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "hico.test");
    const star = await signup(ctx.app, ctx.sql, { name: "Sita Star" });
    await job(owner, star, companyId, "2020-01-01");
    const writers: Client[] = [];
    for (let i = 0; i < 6; i++) {
      const w = await signup(ctx.app, ctx.sql, { name: `Writer ${i}` });
      await job(owner, w, companyId, "2021-01-01");
      writers.push(w);
    }
    const recIds: string[] = [];
    for (const w of writers) {
      const r = await w.req("POST", "/recommendations", { recipientId: star.id, relationship: "same_team", body: TEXT });
      expect(r.status).toBe(201);
      recIds.push(r.body.id);
    }
    let p = (await owner.req("GET", `/users/${star.id}`)).body;
    expect(p.recommendations).toBe(6);
    expect(p.highlightedRecommendations).toEqual([]);

    // Only the receiver can change display.
    expect((await writers[0].req("PUT", `/recommendations/${recIds[0]}/display`, { highlighted: true })).status).toBe(404);
    for (let i = 0; i < 4; i++) expect((await star.req("PUT", `/recommendations/${recIds[i]}/display`, { highlighted: true })).status).toBe(200);
    const fifth = await star.req("PUT", `/recommendations/${recIds[4]}/display`, { highlighted: true });
    expect(fifth.status).toBe(409);
    expect(fifth.body.error.message).toMatch(/up to 4/);

    p = (await owner.req("GET", `/users/${star.id}`)).body;
    expect(p.highlightedRecommendations.map((r: any) => r.id)).toEqual(recIds.slice(0, 4));
    // Public list: highlighted first.
    const list = (await owner.req("GET", `/users/${star.id}/recommendations`)).body;
    expect(list.slice(0, 4).every((r: any) => r.highlighted)).toBe(true);

    // Swap one out, and hide another: hidden ones leave the profile and the count.
    expect((await star.req("PUT", `/recommendations/${recIds[0]}/display`, { highlighted: false })).status).toBe(200);
    expect((await star.req("PUT", `/recommendations/${recIds[4]}/display`, { highlighted: true })).status).toBe(200);
    const hide = await star.req("PUT", `/recommendations/${recIds[1]}/display`, { hidden: true });
    expect(hide.body).toMatchObject({ hidden: true, highlighted: false });
    p = (await owner.req("GET", `/users/${star.id}`)).body;
    expect(p.recommendations).toBe(5);
    expect(p.highlightedRecommendations.map((r: any) => r.id).sort()).toEqual([recIds[2], recIds[3], recIds[4]].sort());
    expect((await owner.req("GET", `/users/${star.id}/recommendations`)).body.map((r: any) => r.id)).not.toContain(recIds[1]);
    // The receiver still sees hidden ones on their own page.
    expect((await star.req("GET", "/me/recommendations")).body.received).toHaveLength(6);
  });

  it("blocks stop recommendations; console accounts have no recommendations page", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "blkco.test");
    const a = await signup(ctx.app, ctx.sql, { name: "Ab Blocker" });
    const b = await signup(ctx.app, ctx.sql, { name: "Bo Blocked" });
    await job(owner, a, companyId, "2022-01-01");
    await job(owner, b, companyId, "2022-01-01");
    await a.req("POST", "/blocks", { targetType: "user", targetId: b.id, kind: "block" });
    expect((await b.req("POST", "/recommendations", { recipientId: a.id, relationship: "same_team", body: TEXT })).status).toBe(403);
    expect((await b.req("GET", "/me/recommendation-colleagues")).body.map((c: any) => c.id)).not.toContain(a.id);

    const admin = await signup(ctx.app, ctx.sql, { name: "Admin Person" });
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    expect((await admin.req("GET", "/me/recommendations")).status).toBe(403);
  });
});
