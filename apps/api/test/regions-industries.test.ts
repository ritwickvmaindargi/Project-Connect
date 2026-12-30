import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INDUSTRIES, LABELS, hasYouTubeLink, youtubeId } from "@connect/shared";
import { addMember, setup, signup, verifiedCompany } from "./helpers.js";
import { ROLES, SHARED_SKILLS, SKILLS, TOPICS } from "../src/db/taxonomy.js";
import { loadLists, matchRole } from "../src/lib/job-import.js";

// 17 Dec (Ritwick): more regions, more industries (HR and recruiting among them), "my role is not listed",
// and YouTube links for companies only.
let ctx: Awaited<ReturnType<typeof setup>>;
let tax: any;
beforeAll(async () => {
  ctx = await setup();
  tax = (await ctx.app.inject({ method: "GET", url: "/taxonomy" })).json();
});
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("Regions and industries", () => {
  it("locations cover more than India", async () => {
    const countries = new Set(tax.locations.map((l: any) => l.country));
    for (const c of ["IN", "AE", "SA", "SG", "GB", "US", "CA", "AU", "DE", "ZA"]) expect(countries, c).toContain(c);
    expect(tax.locations.length).toBeGreaterThan(90);
  });

  it("every industry has roles, skills and topics; HR and recruiting has a place to talk about interviews", async () => {
    expect(INDUSTRIES.length).toBeGreaterThanOrEqual(12);
    for (const ind of INDUSTRIES) {
      expect(tax.roles.some((r: any) => r.industry === ind), `roles ${ind}`).toBe(true);
      expect(tax.skills.some((s: any) => s.industry === ind), `skills ${ind}`).toBe(true);
      expect(tax.topics.some((t: any) => t.industry === ind), `topics ${ind}`).toBe(true);
    }
    expect(tax.topics.find((t: any) => t.name === "Hiring and interviews")?.industry).toBe("hr");
  });

  it("lists the roles and skills that were missing (21 Dec), and every listed name is stored", async () => {
    const roles = (ind: string) => tax.roles.filter((r: any) => r.industry === ind).map((r: any) => r.name);
    for (const n of ["Functional Project Manager", "Technical Project Manager", "Scrum Master", "Project Manager", "Program Manager", "Product Owner", "Agile Coach"])
      expect(roles("it"), n).toContain(n);
    expect(roles("engineering")).toContain("Project Manager");
    // Skill names are unique, so a skill shared by industries is stored once with no industry; none may be lost to a clash.
    const names = [...Object.values(SKILLS).flat(), ...SHARED_SKILLS];
    expect(new Set(names).size).toBe(names.length);
    const stored = new Set(tax.skills.map((s: any) => s.name));
    for (const n of names) expect(stored.has(n), n).toBe(true);
    for (const n of ["Scrum", "Jira", "Project Management", "Excel"]) expect(tax.skills.find((s: any) => s.name === n)?.industry ?? null, n).toBeNull();
    for (const ind of INDUSTRIES) for (const n of ROLES[ind]) expect(roles(ind), `${ind}: ${n}`).toContain(n);
  });

  it("covers every field of work (30 Dec): music, lawyers, education and more, each with a real choice", async () => {
    const roles = (ind: string) => tax.roles.filter((r: any) => r.industry === ind).map((r: any) => r.name);
    expect(roles("arts")).toEqual(expect.arrayContaining(["Musician", "Singer", "Music Producer"]));
    expect(roles("legal")).toEqual(expect.arrayContaining(["Lawyer", "Advocate", "Criminal Lawyer", "Judge"]));
    expect(roles("education")).toEqual(expect.arrayContaining(["Teacher", "Preschool Teacher", "Maths Teacher", "Music Teacher"]));
    for (const ind of INDUSTRIES) {
      expect(LABELS.industry[ind], ind).toBeTruthy();
      expect(roles(ind).length, `roles ${ind}`).toBeGreaterThanOrEqual(20);
      expect(new Set(ROLES[ind]).size, `repeated role in ${ind}`).toBe(ROLES[ind].length);
      const u = await signup(ctx.app, ctx.sql);
      expect((await u.req("PATCH", "/me/profile", { industry: ind, primaryRoleId: tax.roles.find((r: any) => r.industry === ind).id })).status, ind).toBe(200);
    }
    // Names that differ only in capitals would look like the same choice twice.
    for (const list of [[...Object.values(SKILLS).flat(), ...SHARED_SKILLS], Object.values(TOPICS).flat()])
      expect(new Set(list.map((n) => n.toLowerCase())).size).toBe(list.length);
  });

  it("follow suggestions name the shared industry", async () => {
    const [a, b] = [await signup(ctx.app, ctx.sql), await signup(ctx.app, ctx.sql)];
    for (const u of [a, b]) await u.req("PATCH", "/me/profile", { industry: "telecom", primaryRoleId: null });
    const people = (await a.req("GET", "/me/suggestions")).body.people;
    expect(people.find((p: any) => p.id === b.id)?.reason).toBe("Also in Telecommunications");
  });

  it("job imports keep reading office titles as before", async () => {
    const lists = await loadLists(ctx.sql);
    const name = (t: string) => { const r = lists.roles.find((x) => x.id === matchRole(lists, t)); return r && `${r.name}/${r.industry}`; };
    expect(name("Network Engineer")).toBe("Network Engineer/it");
    expect(name("Data Platform Architect")).toBe("Solutions Architect/it");
    expect(name("QA Automation Engineer")).toBe("QA Engineer/it");
    expect(name("Influencer Marketing Lead")).toBe("Marketing Manager/marketing");
    expect(name("Executive Assistant to CEO")).toBe("Executive Assistant/operations");
  });

  it("profiles and companies accept the new industries", async () => {
    const u = await signup(ctx.app, ctx.sql);
    expect((await u.req("PATCH", "/me/profile", { industry: "hr" })).status).toBe(200);
    expect((await u.req("GET", "/me")).body.profile.industry).toBe("hr");
    expect((await u.req("PATCH", "/me/profile", { industry: "plumbing" })).status).toBe(400);
    const c = await u.req("POST", "/companies", { name: "Ledger Co", type: "company", industry: "finance", sizeBand: "1-10", website: "https://ledger.test", domain: "ledger.test", yourTitle: "CFO", yourStartDate: "2024-01-01" });
    expect(c.status).toBe(201);
  });
});

describe("My role is not listed", () => {
  it("stores the person's own role, shows it like a listed role, and a listed role replaces it", async () => {
    const u = await signup(ctx.app, ctx.sql);
    expect((await u.req("PATCH", "/me/profile", { primaryRoleId: null, customRole: "Solar Energy Consultant", headline: "Clean energy" })).status).toBe(200);
    const me = (await u.req("GET", "/me")).body;
    expect(me.profile.customRole).toBe("Solar Energy Consultant");
    expect(me.profile.primaryRole).toMatchObject({ id: null, name: "Solar Energy Consultant", custom: true });
    expect(me.applyReadiness).not.toContain("Choose your primary role");
    const found = (await u.req("GET", "/search?type=people&q=Solar")).body.items.map((x: any) => x.id);
    expect(found).toContain(u.id);

    const role = tax.roles.find((r: any) => r.name === "Technical Recruiter");
    expect((await u.req("PATCH", "/me/profile", { primaryRoleId: role.id })).status).toBe(200);
    const after = (await u.req("GET", "/me")).body.profile;
    expect(after.customRole).toBeNull();
    expect(after.primaryRole).toEqual({ id: role.id, name: "Technical Recruiter" });
    expect((await u.req("PATCH", "/me/profile", { customRole: "x" })).status).toBe(400);
  });
});

describe("YouTube links: companies yes, people no", () => {
  it("recognises YouTube links", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("see https://youtu.be/dQw4w9WgXcQ?t=10")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(hasYouTubeLink("watch it on youtube.com later")).toBe(true);
    expect(hasYouTubeLink("I love YouTube")).toBe(false);
  });

  it("companies can post a video in a blog and comment with one; people cannot", async () => {
    const { owner, companyId } = await verifiedCompany(ctx.app, ctx.sql, "videoco.test");
    const topic = tax.topics.find((t: any) => t.name === "Hiring and interviews").id;
    const blog = await owner.req("POST", `/companies/${companyId}/blogs`, {
      title: "Inside our hiring day", body: "Have a look.\n\n[Watch the video](https://www.youtube.com/watch?v=dQw4w9WgXcQ)", topicId: topic, publish: true,
    });
    expect(blog.status).toBe(201);
    const feedPost = (await owner.req("GET", `/posts/${blog.body.id}`)).body;
    expect(feedPost.videoId).toBe("dQw4w9WgXcQ");

    const person = await signup(ctx.app, ctx.sql);
    const c = await person.req("POST", `/posts/${blog.body.id}/comments`, { body: "Mine is better: https://youtu.be/dQw4w9WgXcQ" });
    expect(c.status).toBe(400);
    expect(c.body.error.message).toMatch(/Only companies/);
    expect((await person.req("POST", `/posts/${blog.body.id}/comments`, { body: "Great video, thanks!" })).status).toBe(201);
    // Diaries allow no links at all.
    expect((await person.req("POST", "/posts", { body: "watch youtu.be/dQw4w9WgXcQ", topicId: topic })).status).toBe(400);

    const editor = await signup(ctx.app, ctx.sql);
    await addMember(ctx.app, ctx.sql, owner, companyId, "videoco.test", editor, "content_editor");
    const asCompany = await editor.req("POST", `/posts/${blog.body.id}/comments`, { body: "Part two: https://youtu.be/dQw4w9WgXcQ", asCompanyId: companyId });
    expect(asCompany.status).toBe(201);
  });
});
