import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { boardFromInput, boilerplateLines, guessExperience, htmlToText, loadLists, matchLocations, matchRole, matchSkills, runDueImports, type FetchJson } from "../src/lib/job-import.js";
import { setup, signup, type Client } from "./helpers.js";

// Stand-in career boards: tests never touch the network.
const boards: Record<string, any> = {};
const calls: string[] = [];
const fake: FetchJson = async (url) => {
  calls.push(url);
  if (!(url in boards)) throw new Error("Board not found. Check the board name.");
  const v = boards[url];
  if (v instanceof Error) throw v;
  return structuredClone(v);
};
const GH = "https://boards-api.greenhouse.io/v1/boards/acmeindia/jobs?content=true";
const LONG = "We build payments for India. You will design and run services in Java and Kubernetes on AWS. 3-5 years of experience.";
const gh = (id: number, title: string, location: string, content = `&lt;p&gt;${LONG}&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Own services&lt;/li&gt;&lt;/ul&gt;`) =>
  ({ id, title, location: { name: location }, absolute_url: `https://job-boards.greenhouse.io/acmeindia/jobs/${id}`, content, offices: [] });

let ctx: Awaited<ReturnType<typeof setup>>;
let app: Awaited<ReturnType<typeof buildApp>>;
let admin: Client;
let mod: Client;
let member: Client;
beforeAll(async () => {
  ctx = await setup();
  app = await buildApp({ db: ctx.sql, logger: false, rateLimit: false, jobBoardFetch: fake });
  admin = await signup(app, ctx.sql, { name: "Platform Admin" });
  await ctx.sql`UPDATE users SET platform_role = 'admin' WHERE id = ${admin.id}`;
  mod = await signup(app, ctx.sql, { name: "Mod Person" });
  await ctx.sql`UPDATE users SET platform_role = 'moderator' WHERE id = ${mod.id}`;
  member = await signup(app, ctx.sql, { name: "Meera Member" });
});
afterAll(async () => { await app.close(); await ctx.app.close(); await ctx.sql.end(); });

const jobsOf = (sourceId: string) => ctx.sql`
  SELECT j.*, array(SELECT l.name FROM job_locations jl JOIN locations l ON l.id = jl.location_id WHERE jl.job_id = j.id ORDER BY l.name) AS locs,
    (SELECT name FROM roles WHERE id = j.role_id) AS role
  FROM jobs j WHERE source_id = ${sourceId} ORDER BY external_id`;

describe("Real jobs from company career boards (21 Dec, DECISIONS JI1-JI9)", () => {
  it("comes with a starter list of boards that post India jobs", async () => {
    const r = await admin.req("GET", "/admin/job-sources");
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThanOrEqual(20);
    expect(r.body.items.map((s: any) => s.employerName)).toEqual(expect.arrayContaining(["Razorpay", "Paytm", "Swiggy"]));
    // Keep the starter boards out of the rest of these tests.
    await ctx.sql`UPDATE job_sources SET active = false`;
  });

  it("only platform admins manage career boards", async () => {
    expect((await mod.req("GET", "/admin/job-sources")).status).toBe(403);
    expect((await member.req("POST", "/admin/job-sources", { ats: "lever", board: "x", employerName: "X Co" })).status).toBe(403);
  });

  it("refuses a board that cannot be read, and saves nothing", async () => {
    const r = await admin.req("POST", "/admin/job-sources", { ats: "greenhouse", board: "nosuchco", employerName: "No Such Co" });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/Couldn't read that board/);
    expect((await ctx.sql`SELECT 1 FROM job_sources WHERE board = 'nosuchco'`).length).toBe(0);
  });

  let src: string;
  it("adds India jobs with a matching role as open Listed jobs; skips other countries and unknown roles", async () => {
    boards[GH] = { jobs: [
      gh(1, "Senior Backend Engineer", "Bangalore, India"),
      gh(2, "Software Engineer II", "Remote - India"),
      gh(3, "Account Executive", "London, United Kingdom"),
      gh(4, "Chief Vibes Officer", "Gurgaon"),
      gh(5, "Performance Marketing Manager (Hybrid)", "Hybrid in Mumbai, India"),
    ] };
    const r = await admin.req("POST", "/admin/job-sources", { ats: "greenhouse", board: "https://boards.greenhouse.io/acmeindia", employerName: "Acme India" });
    expect(r.status).toBe(201);
    src = r.body.id;
    expect(r.body.result).toMatchObject({ ok: true, added: 3, skipped: 1, closed: 0 });
    const jobs = await jobsOf(src);
    expect(jobs.map((j) => j.external_id)).toEqual(["1", "2", "5"]);
    const [be, sw, mk] = jobs;
    expect(be).toMatchObject({ status: "open", role: "Backend Engineer", employer_name: "Acme India", apply_url: "https://job-boards.greenhouse.io/acmeindia/jobs/1", exp_min: 3, exp_max: 5, salary_min: null });
    expect(be.locs).toEqual(["Bengaluru"]);
    expect(be.description).toContain("• Own services");
    expect(be.description).not.toMatch(/<|&lt;/);
    expect(sw).toMatchObject({ role: "Software Engineer", work_mode: "remote" });
    expect(sw.locs).toEqual(["Remote (India)"]);
    expect(mk).toMatchObject({ role: "Performance Marketing Manager", work_mode: "hybrid" });
    const skills = await ctx.sql`SELECT s.name FROM job_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_id = ${be.id}`;
    expect(skills.map((s) => s.name)).toEqual(expect.arrayContaining(["Java", "Kubernetes", "AWS"]));
  });

  it("shows imported jobs to everyone as Listed by the platform, with the employer's apply link for members", async () => {
    const [be] = await jobsOf(src);
    const s = await app.inject({ method: "GET", url: "/jobs?listedBy=platform&q=Acme" });
    const hit = JSON.parse(s.body).items.find((j: any) => j.id === be.id);
    expect(hit).toMatchObject({ listedByPlatform: true, employerName: "Acme India" });
    const m = await member.req("GET", `/jobs/${be.id}`);
    expect(m.body.applyUrl).toBe(be.apply_url);
  });

  it("does not add a job twice, closes jobs the employer took down and reopens them if they come back", async () => {
    const again = await admin.req("POST", `/admin/job-sources/${src}/run`);
    expect(again.body).toMatchObject({ ok: true, added: 0, closed: 0, seen: 3 });
    boards[GH].jobs = boards[GH].jobs.filter((j: any) => j.id !== 2);
    expect((await admin.req("POST", `/admin/job-sources/${src}/run`)).body).toMatchObject({ added: 0, closed: 1 });
    let [, sw] = await jobsOf(src);
    expect(sw.status).toBe("finalized");
    boards[GH].jobs.push(gh(2, "Software Engineer II", "Remote - India"));
    expect((await admin.req("POST", `/admin/job-sources/${src}/run`)).body).toMatchObject({ added: 0, reopened: 1 });
    [, sw] = await jobsOf(src);
    expect(sw.status).toBe("open");
  });

  it("leaves a job an admin closed by hand closed, even while the employer still lists it", async () => {
    const [be] = await jobsOf(src);
    expect((await admin.req("POST", `/admin/platform-jobs/${be.id}/close`, {})).status).toBe(200);
    await admin.req("POST", `/admin/job-sources/${src}/run`);
    expect((await jobsOf(src))[0].status).toBe("finalized");
  });

  it("changes no job when the board cannot be read, and shows the error", async () => {
    boards[GH] = new Error("The board answered 503");
    const r = await admin.req("POST", `/admin/job-sources/${src}/run`);
    expect(r.body).toMatchObject({ ok: false, closed: 0 });
    expect((await jobsOf(src)).filter((j) => j.status === "open").length).toBe(2);
    const list = await admin.req("GET", "/admin/job-sources");
    expect(list.body.items.find((s: any) => s.id === src)).toMatchObject({ lastOk: false, lastError: "The board answered 503", openJobs: 2 });
  });

  it("reads Lever, Ashby and SmartRecruiters boards too", async () => {
    boards["https://api.lever.co/v0/postings/leverco?mode=json"] = [
      { id: "l1", text: "Frontend Developer", categories: { commitment: "Full-Time", location: "Pune, Maharashtra", allLocations: ["Pune, Maharashtra"] }, country: "IN", workplaceType: "onsite",
        hostedUrl: "https://jobs.lever.co/leverco/l1", description: `<div>${LONG}</div>`, lists: [{ text: "What you'll do", content: "<li>Ship UI</li>" }], additional: "" },
      { id: "l2", text: "Frontend Developer", categories: { location: "Berlin" }, country: "DE", hostedUrl: "https://jobs.lever.co/leverco/l2", description: LONG },
    ];
    boards["https://api.ashbyhq.com/posting-api/job-board/ashco"] = { jobs: [
      { id: "a1", title: "Data Scientist", location: "India", secondaryLocations: [], isListed: true, workplaceType: "Remote", employmentType: "FullTime",
        jobUrl: "https://jobs.ashbyhq.com/ashco/a1", descriptionHtml: `<p>${LONG}</p>` },
      { id: "a2", title: "Data Scientist", location: "Hyderabad, India", isListed: false, jobUrl: "https://jobs.ashbyhq.com/ashco/a2", descriptionHtml: LONG },
    ] };
    const SR = "https://api.smartrecruiters.com/v1/companies/SRco/postings";
    boards[`${SR}?country=in&limit=100&offset=0`] = { totalFound: 1, content: [
      { id: "9001", name: "SEO Specialist Intern", location: { city: "Chennai", country: "in", fullLocation: "Chennai, TN, India", remote: false }, typeOfEmployment: { label: "Internship" }, experienceLevel: { id: "internship" } },
    ] };
    boards[`${SR}/9001`] = { jobAd: { sections: { jobDescription: { title: "Job Description", text: `<p>${"Grow our search traffic with SEO and Google Analytics. ".repeat(2)}</p>` } } } };

    const lv2 = await admin.req("POST", "/admin/job-sources", { ats: "lever", board: "jobs.lever.co/leverco", employerName: "Lever Co" });
    expect(lv2.body.result).toMatchObject({ ok: true, added: 1 });
    const [l1] = await jobsOf(lv2.body.id);
    expect(l1).toMatchObject({ role: "Frontend Engineer", work_mode: "onsite", apply_url: "https://jobs.lever.co/leverco/l1" });
    expect(l1.description).toContain("What you'll do\n\n• Ship UI");

    const as = await admin.req("POST", "/admin/job-sources", { ats: "ashby", board: "ashco", employerName: "Ash Co" });
    expect(as.body.result).toMatchObject({ ok: true, added: 1 });
    const [a1] = await jobsOf(as.body.id);
    expect(a1).toMatchObject({ role: "Data Scientist", work_mode: "remote" });
    expect(a1.locs).toEqual(["Remote (India)"]);

    const sr = await admin.req("POST", "/admin/job-sources", { ats: "smartrecruiters", board: "SRco", employerName: "SR Co" });
    expect(sr.body.result).toMatchObject({ ok: true, added: 1 });
    const [s1] = await jobsOf(sr.body.id);
    expect(s1).toMatchObject({ role: "SEO Specialist", employment_type: "intern", exp_min: 0, exp_max: 1, apply_url: "https://jobs.smartrecruiters.com/SRco/9001" });
    expect(s1.locs).toEqual(["Chennai"]);
    expect(s1.description).toContain("Grow our search traffic");
  });

  it("the daily run reads only active boards not read in the last 24 hours", async () => {
    calls.length = 0;
    await ctx.sql`UPDATE job_sources SET last_run_at = now() - interval '25 hours' WHERE board = 'leverco'`;
    const r = await runDueImports(ctx.sql, fake);
    expect(Object.keys(r).length).toBe(1);
    expect(calls).toEqual(["https://api.lever.co/v0/postings/leverco?mode=json"]);
    expect(Object.keys(await runDueImports(ctx.sql, fake)).length).toBe(0);
  });

  it("pausing a board stops its import; removing it closes the open jobs it brought in", async () => {
    const [ash] = await ctx.sql`SELECT id FROM job_sources WHERE board = 'ashco'`;
    expect((await admin.req("PATCH", `/admin/job-sources/${ash.id}`, { active: false })).status).toBe(200);
    await ctx.sql`UPDATE job_sources SET last_run_at = NULL WHERE id = ${ash.id}`;
    expect(Object.keys(await runDueImports(ctx.sql, fake))).not.toContain(ash.id);
    const d = await admin.req("DELETE", `/admin/job-sources/${ash.id}`);
    expect(d.body).toMatchObject({ ok: true, closedJobs: 1 });
    const left = await ctx.sql`SELECT status, source_id FROM jobs WHERE external_id = 'a1'`;
    expect(left[0]).toMatchObject({ status: "finalized", source_id: null });
    const a = await ctx.sql`SELECT action FROM audit_log WHERE action LIKE 'job_source.%' OR action LIKE 'platform_job.import%'`;
    expect(new Set(a.map((x) => x.action))).toEqual(new Set(["job_source.create", "job_source.run", "job_source.update", "job_source.delete", "platform_job.import", "platform_job.import_close", "platform_job.import_reopen"]));
  });
});

describe("Skills on imported jobs (HF6)", () => {
  const URL = "https://boards-api.greenhouse.io/v1/boards/snowflake/jobs?content=true";
  const ad = (needs: string) => `&lt;p&gt;Snowflake runs payroll and Salesforce tools for thousands of firms.&lt;/p&gt;&lt;p&gt;${needs}&lt;/p&gt;`;
  const skillsOf = async (sourceId: string) => Object.fromEntries((await ctx.sql`
    SELECT j.external_id, array(SELECT s.name FROM job_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_id = j.id ORDER BY s.name) AS skills
    FROM jobs j WHERE j.source_id = ${sourceId}`).map((r) => [r.external_id, r.skills]));

  it("ignores the employer's standard text and its own name, and leaves jobs an admin edited alone", async () => {
    boards[URL] = { jobs: [
      gh(1, "Backend Engineer", "Pune, India", ad("You write Java with Snowflake.")),
      gh(2, "Data Scientist", "Pune, India", ad("You write Python and excel at your work.")),
      gh(3, "Accountant", "Pune, India", ad("You keep books in Excel.")),
    ] };
    const r = await admin.req("POST", "/admin/job-sources", { ats: "greenhouse", board: "snowflake", employerName: "Snowflake" });
    const src = r.body.id;
    expect(await skillsOf(src)).toEqual({ 1: ["Java"], 2: ["Python"], 3: ["Excel"] });

    // The next read corrects skills stored earlier, except on a job an admin has edited.
    const [aws] = await ctx.sql`SELECT id FROM skills WHERE name = 'AWS'`;
    const [one, two] = await jobsOf(src);
    await ctx.sql`INSERT INTO job_skills (job_id, skill_id) VALUES (${one.id}, ${aws.id})`;
    expect((await admin.req("PATCH", `/admin/platform-jobs/${two.id}`, { skillIds: [aws.id] })).status).toBe(200);
    expect((await admin.req("POST", `/admin/job-sources/${src}/run`)).body).toMatchObject({ ok: true });
    expect(await skillsOf(src)).toMatchObject({ 1: ["Java"], 2: ["AWS"] });
  });

  it("keeps an ad's own text when the same ad is posted many times", () => {
    expect(boilerplateLines(Array.from({ length: 9 }, () => ({ roleId: 1, description: "Field sales in Excel" }))).size).toBe(0);
    expect(boilerplateLines([1, 2, 3].map((roleId) => ({ roleId, description: "Field sales in Excel" }))).size).toBe(0);
  });

  it("does not take everyday words for tools", async () => {
    const lists = await loadLists(ctx.sql);
    expect(matchSkills(lists, "You excel under pressure, react fast and spark ideas every workday.")).toEqual([]);
    expect(matchSkills(lists, "Excel, React and Spark").length).toBe(3);
  });
});

describe("Matching board postings to Cohort's lists", () => {
  it("reads board names from careers links", () => {
    expect(boardFromInput("greenhouse", "https://boards.greenhouse.io/razorpay")).toBe("razorpay");
    expect(boardFromInput("greenhouse", "https://job-boards.greenhouse.io/groww/jobs/123")).toBe("groww");
    expect(boardFromInput("greenhouse", "https://boards.greenhouse.io/embed/job_board?for=okta")).toBe("okta");
    expect(boardFromInput("lever", "https://jobs.lever.co/paytm/abc")).toBe("paytm");
    expect(boardFromInput("ashby", "https://jobs.ashbyhq.com/atlan")).toBe("atlan");
    expect(boardFromInput("smartrecruiters", "https://jobs.smartrecruiters.com/Swiggy/744")).toBe("Swiggy");
    expect(boardFromInput("lever", "bad name!")).toBeNull();
  });

  it("matches roles, places and experience", async () => {
    const lists = await loadLists(ctx.sql);
    const role = async (t: string) => { const id = matchRole(lists, t); return id && (await ctx.sql`SELECT name FROM roles WHERE id = ${id}`)[0].name; };
    expect(await role("SDE 2 - Payments")).toBe("Software Engineer");
    expect(await role("Senior Product Manager, Growth")).toBe("Product Manager");
    expect(await role("Lead Android Developer")).toBe("Mobile Engineer");
    expect(await role("Office Plant Whisperer")).toBeNull();
    const names = async (ids: number[]) => (await ctx.sql`SELECT name FROM locations WHERE id = ANY(${ids}) ORDER BY name`).map((l) => l.name);
    expect(await names(matchLocations(lists, ["Gurgaon, Haryana", "New Delhi"], "onsite"))).toEqual(["Delhi", "Gurugram"]);
    expect(await names(matchLocations(lists, ["Bengaluru, India"], "remote"))).toEqual(["Bengaluru", "Remote (India)"]);
    expect(matchLocations(lists, ["San Francisco, CA"], null)).toEqual([]);
    expect(guessExperience("Engineer", "You have 5+ years of relevant experience")).toEqual([5, 10]);
    expect(guessExperience("Staff Engineer", "No numbers here")).toEqual([7, 12]);
    expect(htmlToText("&lt;h2&gt;Hi &amp;amp; welcome&lt;/h2&gt;&lt;p&gt;Line&lt;br&gt;two&lt;/p&gt;")).toBe("Hi & welcome\n\nLine\ntwo");
  });
});
