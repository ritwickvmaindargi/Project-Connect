import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { client, setup, signup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

async function joinWith(invite: string | undefined, name: string) {
  const r = await ctx.app.inject({
    method: "POST", url: "/auth/signup",
    payload: { email: `${name.toLowerCase().replace(/\W/g, "")}_${Date.now()}@example.com`, password: "correct horse battery", name, careerStage: "student", confirmAge16: true, acceptTerms: true, ...(invite ? { inviteCode: invite } : {}) },
  });
  expect(r.statusCode).toBe(201);
  const { userId, token } = JSON.parse(r.body);
  return client(ctx.app, userId, token);
}

describe("Invite a friend (21 Dec)", () => {
  it("gives each member one reusable link; a friend who joins follows the inviter, and the inviter is told", async () => {
    const asha = await signup(ctx.app, ctx.sql, { name: "Asha Rao" });
    const mine = await asha.req("GET", "/me/invite-link");
    expect(mine.status).toBe(200);
    expect(mine.body.joined).toBe(0);
    expect(mine.body.url).toContain(`/signup?invite=${mine.body.code}`);
    // Same link every time.
    expect((await asha.req("GET", "/me/invite-link")).body.code).toBe(mine.body.code);

    // The sign-up page can show who invited you, without signing in.
    const pub = await ctx.app.inject({ method: "GET", url: `/invite-links/${mine.body.code}` });
    expect(pub.statusCode).toBe(200);
    expect(JSON.parse(pub.body).inviter.name).toBe("Asha Rao");

    const ravi = await joinWith(mine.body.code, "Ravi Kumar");
    const meera = await joinWith(mine.body.code, "Meera Iyer");
    const following = await ravi.req("GET", `/users/${ravi.id}/following`);
    expect(following.body.map((f: any) => f.id)).toContain(asha.id);

    const notes = await asha.req("GET", "/notifications");
    const list = notes.body.items ?? notes.body;
    const joined = list.filter((n: any) => n.type === "invite_joined");
    expect(joined).toHaveLength(2);
    expect(joined[0].payload.celebrate).toBe("friend_joined");

    // Follow back one of them; the invite page shows who joined and who is followed back.
    await asha.req("POST", "/follows", { targetType: "user", targetId: ravi.id });
    const after = await asha.req("GET", "/me/invite-link");
    expect(after.body.joined).toBe(2);
    const byId = Object.fromEntries(after.body.people.map((p: any) => [p.id, p.followingBack]));
    expect(byId).toEqual({ [ravi.id]: true, [meera.id]: false });

    const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM users WHERE invited_by = ${asha.id}`;
    expect(n).toBe(2);
  });

  it("turns off the old link when a member makes a new one; old and unknown codes are ignored at sign-up", async () => {
    const kabir = await signup(ctx.app, ctx.sql, { name: "Kabir Shah" });
    const old = (await kabir.req("GET", "/me/invite-link")).body.code;
    const fresh = await kabir.req("POST", "/me/invite-link/reset");
    expect(fresh.status).toBe(200);
    expect(fresh.body.code).not.toBe(old);
    expect((await ctx.app.inject({ method: "GET", url: `/invite-links/${old}` })).statusCode).toBe(404);

    const viaOld = await joinWith(old, "Old Link Person");
    const viaUnknown = await joinWith("nosuchcode1", "Unknown Code Person");
    for (const p of [viaOld, viaUnknown]) {
      const [u] = await ctx.sql`SELECT invited_by FROM users WHERE id = ${p.id}`;
      expect(u.invited_by).toBeNull();
    }
    await joinWith(fresh.body.code, "New Link Person");
    expect((await kabir.req("GET", "/me/invite-link")).body.joined).toBe(1);
  });

  it("keeps admin accounts out, and counts invited members on the admin overview", async () => {
    const admin = await signup(ctx.app, ctx.sql, { name: "Admin" });
    await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
    expect((await admin.req("GET", "/me/invite-link")).status).toBe(403);
    expect((await admin.req("POST", "/me/invite-link/reset")).status).toBe(403);
    const stats = await admin.req("GET", "/admin/stats");
    expect(stats.status).toBe(200);
    expect(stats.body.people.invited).toBe(3);
    expect(stats.body.people.invited7d).toBe(3);
  });
});
