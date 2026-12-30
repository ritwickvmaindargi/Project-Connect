import { LIMITS } from "@connect/shared";
import type { Db, Sql } from "../db/index.js";
import { platformCompanyId } from "../modules/platform-jobs.js";
import { audit } from "./audit.js";

/**
 * Real jobs from employers' public career boards (21 Dec, Ritwick: "company career boards"). Greenhouse, Lever, Ashby and
 * SmartRecruiters each publish a company's open jobs as public JSON so other sites can show them. Once a day each active
 * source is read; India jobs whose title matches a Cohort role are added as "Listed by Cohort" jobs (apply on the employer's
 * site), kept open while the employer lists them, and closed when the employer takes them down. DECISIONS JI1-JI9.
 */
export const ATS = ["greenhouse", "lever", "ashby", "smartrecruiters"] as const;
export type Ats = (typeof ATS)[number];
export type FetchJson = (url: string) => Promise<any>;

export interface Posting {
  externalId: string;
  title: string;
  locations: string[];
  /** onsite / hybrid / remote when the board says so. */
  workplace: "onsite" | "hybrid" | "remote" | null;
  commitment: string;
  url: string;
  /** Hint from the board's own seniority field, if any (SmartRecruiters). */
  level?: string | null;
  description: () => Promise<string>;
}

/** How often each board is read. */
export const IMPORT_EVERY_HOURS = 24;
/** At most this many new jobs from one board per run, so one large board cannot flood the Jobs page. */
export const MAX_NEW_PER_RUN = 150;
const UA = "CohortJobImport/1.0 (+https://procohort.com)";

export const defaultFetchJson: FetchJson = async (url) => {
  const r = await fetch(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(20_000) });
  if (r.status === 404) throw new Error("Board not found. Check the board name.");
  if (!r.ok) throw new Error(`The board answered ${r.status}`);
  return r.json();
};

/** Accepts a board name or a careers page link (boards.greenhouse.io/acme, jobs.lever.co/acme, ...) and returns the board name. */
export function boardFromInput(ats: Ats, input: string): string | null {
  let s = input.trim();
  if (/^[\w-]+(\.[\w-]+)+\//.test(s)) s = `https://${s}`; // a link pasted without https://
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const parts = u.pathname.split("/").filter(Boolean);
      if (ats === "greenhouse") s = u.searchParams.get("for") ?? (parts[0] === "embed" ? "" : parts[parts[0] === "v1" ? 2 : 0] ?? "");
      else if (ats === "smartrecruiters" && parts[0] === "v1") s = parts[2] ?? "";
      else if (ats === "ashby" && parts[0] === "posting-api") s = parts[2] ?? "";
      else if (ats === "lever" && parts[0] === "v0") s = parts[2] ?? "";
      else s = parts[0] ?? "";
    } catch {
      return null;
    }
  }
  return /^[A-Za-z0-9._-]{1,100}$/.test(s) ? s : null;
}

// ---- HTML to plain text (the job page shows the description as plain text with line breaks) -------------------------
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", bull: "•", middot: "·" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
export function htmlToText(html: string): string {
  let s = html;
  // Greenhouse sends the HTML escaped once more.
  if (/&lt;\/?[a-z]/i.test(s) && !/<\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|ul|ol|li|tr|section)>/gi, "\n")
    .replace(/<(p|div|h[1-6]|ul|ol|tr|section)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  s = decodeEntities(s)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n•\s*\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

// ---- Reading each hiring tool's public board -------------------------------------------------------------------------
function workplaceFromText(...texts: (string | null | undefined)[]): Posting["workplace"] {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (/\bhybrid\b/.test(t)) return "hybrid";
  if (/\bremote\b/.test(t)) return "remote";
  if (/\b(in[- ]office|on[- ]?site)\b/.test(t)) return "onsite";
  return null;
}
const enc = encodeURIComponent;

async function readGreenhouse(board: string, get: FetchJson): Promise<Posting[]> {
  const d = await get(`https://boards-api.greenhouse.io/v1/boards/${enc(board)}/jobs?content=true`);
  return (d?.jobs ?? []).map((j: any): Posting => {
    const loc = String(j.location?.name ?? "");
    const offices = (j.offices ?? []).map((o: any) => String(o.location || o.name || ""));
    return {
      externalId: String(j.id), title: String(j.title ?? ""), locations: [...loc.split(/;|\|/), ...offices].map((x) => x.trim()).filter(Boolean),
      workplace: workplaceFromText(loc, j.title), commitment: String(j.title ?? ""), url: String(j.absolute_url ?? ""),
      description: async () => htmlToText(String(j.content ?? "")),
    };
  });
}

async function readLever(board: string, get: FetchJson): Promise<Posting[]> {
  const d = await get(`https://api.lever.co/v0/postings/${enc(board)}?mode=json`);
  if (!Array.isArray(d)) throw new Error("Board not found. Check the board name.");
  return d.map((j: any): Posting => {
    const c = j.categories ?? {};
    const locs: string[] = c.allLocations?.length ? c.allLocations : [c.location].filter(Boolean);
    if (j.country === "IN" && !locs.some((l) => /india/i.test(l))) locs.push(locs.length ? `${locs[0]}, India` : "India");
    const wp = String(j.workplaceType ?? "").toLowerCase();
    return {
      externalId: String(j.id), title: String(j.text ?? ""), locations: locs.map(String),
      workplace: wp === "onsite" || wp === "hybrid" || wp === "remote" ? wp : workplaceFromText(...locs), commitment: String(c.commitment ?? ""),
      url: String(j.hostedUrl ?? ""),
      description: async () => htmlToText([
        j.description ?? "",
        ...(j.lists ?? []).map((l: any) => `<h3>${l.text ?? ""}</h3><ul>${l.content ?? ""}</ul>`),
        j.additional ?? "",
      ].join("\n")),
    };
  });
}

async function readAshby(board: string, get: FetchJson): Promise<Posting[]> {
  const d = await get(`https://api.ashbyhq.com/posting-api/job-board/${enc(board)}`);
  if (!Array.isArray(d?.jobs)) throw new Error("Board not found. Check the board name.");
  return d.jobs.filter((j: any) => j.isListed !== false).map((j: any): Posting => {
    const locs = [j.location, ...(j.secondaryLocations ?? []).map((s: any) => s.location), j.address?.postalAddress?.addressLocality && `${j.address.postalAddress.addressLocality}, ${j.address.postalAddress.addressCountry ?? ""}`, j.address?.postalAddress?.addressCountry]
      .filter(Boolean).map(String);
    const wp = String(j.workplaceType ?? "").toLowerCase();
    return {
      externalId: String(j.id), title: String(j.title ?? ""), locations: locs,
      workplace: wp === "onsite" ? "onsite" : wp === "hybrid" ? "hybrid" : wp === "remote" || j.isRemote ? "remote" : null,
      commitment: String(j.employmentType ?? ""), url: String(j.jobUrl ?? ""),
      description: async () => (j.descriptionHtml ? htmlToText(String(j.descriptionHtml)) : String(j.descriptionPlain ?? "").trim()),
    };
  });
}

async function readSmartRecruiters(board: string, get: FetchJson): Promise<Posting[]> {
  const base = `https://api.smartrecruiters.com/v1/companies/${enc(board)}/postings`;
  const out: any[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const d = await get(`${base}?country=in&limit=100&offset=${offset}`);
    const page = d?.content ?? [];
    out.push(...page);
    if (page.length < 100 || out.length >= (d?.totalFound ?? 0)) break;
  }
  return out.map((j: any): Posting => {
    const l = j.location ?? {};
    return {
      externalId: String(j.id), title: String(j.name ?? ""), locations: [String(l.fullLocation ?? [l.city, l.country === "in" ? "India" : l.country].filter(Boolean).join(", "))],
      workplace: l.remote ? "remote" : l.hybrid ? "hybrid" : "onsite", commitment: String(j.typeOfEmployment?.label ?? ""),
      level: j.experienceLevel?.id ?? null,
      url: `https://jobs.smartrecruiters.com/${enc(board)}/${enc(String(j.id))}`,
      // The list has no description; read the job itself only when it is about to be added.
      description: async () => {
        const full = await get(`${base}/${enc(String(j.id))}`);
        const sections = full?.jobAd?.sections ?? {};
        return htmlToText(["jobDescription", "qualifications", "additionalInformation", "companyDescription"]
          .map((k) => sections[k]?.text ? `<h3>${sections[k].title ?? ""}</h3>${sections[k].text}` : "").join("\n"));
      },
    };
  });
}

export async function readBoard(ats: Ats, board: string, get: FetchJson = defaultFetchJson): Promise<Posting[]> {
  const read = { greenhouse: readGreenhouse, lever: readLever, ashby: readAshby, smartrecruiters: readSmartRecruiters }[ats];
  const all = await read(board, get);
  return all.filter((p) => p.externalId && p.title.trim().length >= 3 && /^https:\/\//.test(p.url) && p.url.length <= 1000);
}

// ---- Matching a posting to Cohort's lists ----------------------------------------------------------------------------
/** Other spellings of Indian cities on job boards. */
const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru", "bengaluru-vtp": "Bengaluru", gurgaon: "Gurugram", "new delhi": "Delhi", "delhi ncr": "Delhi", ncr: "Delhi",
  bombay: "Mumbai", "navi mumbai": "Mumbai", thane: "Mumbai", madras: "Chennai", calcutta: "Kolkata", trivandrum: "Thiruvananthapuram",
  cochin: "Kochi", mysore: "Mysuru", mangalore: "Mangaluru", vizag: "Visakhapatnam", "greater noida": "Noida", baroda: "Vadodara",
};

export interface Lists {
  locations: { id: number; name: string }[];
  remoteIndiaId: number | null;
  roles: { id: number; name: string; industry: string; re: RegExp }[];
  roleByName: Map<string, number>;
  skills: { id: number; name: string; re: RegExp }[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (s: string, flags = "i") => new RegExp(`(?<![A-Za-z0-9])${escapeRe(s)}(?![A-Za-z0-9])`, flags);
const INDUSTRY_ORDER = ["it", "marketing", "sales", "hr", "finance", "operations", "consulting", "media", "legal", "education", "engineering", "healthcare"];
/** Industries outside the list above (30 Dec) come last, so a role name they share keeps its first industry. */
const industryRank = (i: string) => (INDUSTRY_ORDER.indexOf(i) + INDUSTRY_ORDER.length + 1) % (INDUSTRY_ORDER.length + 1);

/** Tools whose names are also ordinary words. */
const WORDLIKE_SKILLS = new Set(["Excel", "Spark", "React", "Workday", "Blender", "Unity", "Rhino", "Nuke", "Broadcasting", "Leasing", "Diplomacy", "Dispensing"]);

export async function loadLists(db: Db): Promise<Lists> {
  const locations = await db<{ id: number; name: string }[]>`SELECT id, name FROM locations WHERE country = 'IN' AND active`;
  const roles = await db<{ id: number; name: string; industry: string }[]>`SELECT id, name, industry FROM roles WHERE active`;
  roles.sort((a, b) => industryRank(a.industry) - industryRank(b.industry));
  const roleByName = new Map<string, number>();
  for (const r of roles) if (!roleByName.has(r.name.toLowerCase())) roleByName.set(r.name.toLowerCase(), r.id);
  // Short skill names (SQL, AWS, Git) and tools that are also everyday words ("you excel at") must match in capitals;
  // one- and two-letter ones (C, Go, R) are too ambiguous to look for.
  const skills = (await db<{ id: number; name: string }[]>`SELECT id, name FROM skills WHERE active`)
    .filter((s) => s.name.length >= 3)
    .map((s) => ({ id: s.id, name: s.name, re: word(s.name, s.name.length <= 4 || WORDLIKE_SKILLS.has(s.name) ? "" : "i") }));
  return {
    locations, remoteIndiaId: locations.find((l) => l.name === "Remote (India)")?.id ?? null,
    roles: roles.map((r) => ({ ...r, re: word(r.name) })), roleByName, skills,
  };
}

/** Cohort's India locations for a posting; an "India" place with no known city counts as Remote (India) (JI3). */
export function matchLocations(lists: Lists, locs: string[], workplace: Posting["workplace"]): number[] {
  const out = new Set<number>();
  let anyIndia = false;
  for (const raw of locs) {
    const t = raw.toLowerCase();
    let hit = false;
    for (const l of lists.locations) if (l.name !== "Remote (India)" && word(l.name).test(t)) { out.add(l.id); hit = true; }
    for (const [alias, name] of Object.entries(CITY_ALIASES)) {
      if (word(alias).test(t)) {
        const l = lists.locations.find((x) => x.name === name);
        if (l) { out.add(l.id); hit = true; }
      }
    }
    if (hit || /\bindia\b/.test(t)) anyIndia = true;
  }
  if (anyIndia && lists.remoteIndiaId && (workplace === "remote" || out.size === 0)) out.add(lists.remoteIndiaId);
  return [...out].slice(0, 20);
}

/** Other job-board words for Cohort roles, tried in order when no role name appears in the title. */
const ROLE_SYNONYMS: [RegExp, string][] = [
  [/front[\s-]?end/i, "Frontend Engineer"], [/back[\s-]?end/i, "Backend Engineer"], [/full[\s-]?stack/i, "Full Stack Engineer"],
  [/\b(android|ios|mobile)\b/i, "Mobile Engineer"], [/\bsre\b|site reliability/i, "Site Reliability Engineer"],
  [/\b(ml|machine learning|ai)\b.*\b(engineer|scientist|researcher)\b/i, "Machine Learning Engineer"], [/data scien|decision science/i, "Data Scientist"],
  [/\b(sdet|qa|quality assurance|test(ing)? engineer)\b/i, "QA Engineer"], [/\b(support engineer|tse)\b/i, "Technical Support Engineer"],
  [/\b(infosec|security)\b/i, "Security Engineer"], [/\b(solutions?|sales) (engineer|consultant)\b|\bpre-?sales\b/i, "Pre-Sales Consultant"],
  [/\b(sdr|bdr|(sales|account|business) development rep)/i, "Sales Development Representative"], [/\b(account director|account executive)\b/i, "Account Executive"],
  [/\b(account manager|kam)\b/i, "Key Account Manager"], [/\bcustomer success\b/i, "Customer Success Manager"],
  [/\bhrbp\b/i, "HR Business Partner"], [/\b(talent acquisition|recruit)/i, "Recruiter"], [/\b(hr|human resources|people partner)\b/i, "HR Manager"],
  [/\b(designer|design lead)\b/i, "Product Designer"], [/\bproduct management\b|\bproduct (lead|head|director)\b|\bhead of product\b/i, "Product Manager"],
  [/\b(sde|software development engineer|software developer|developer|programmer|member of technical staff|mts)\b/i, "Software Engineer"],
  [/\bengineering (lead|director|head)\b|\bdirector,? engineering\b/i, "Engineering Manager"], [/\barchitect/i, "Solutions Architect"],
  [/\b(product|business|strategy|systems) analyst\b/i, "Business Analyst"], [/\banalytics\b|\bdata\b.*\banalyst\b/i, "Data Analyst"],
  [/\baudit/i, "Internal Auditor"], [/\bfp&a\b/i, "FP&A Manager"], [/\btax(ation)?\b/i, "Tax Consultant"], [/\baccount(ing|ant)\b/i, "Accountant"],
  [/\b(procurement|purchase|sourcing)\b/i, "Procurement Specialist"], [/\blegal\b/i, "Legal Manager"], [/\bcompliance\b/i, "Compliance Officer"],
  [/\b(tele ?caller|telesales)\b/i, "Telesales Executive"], [/\bcopy\b|copywrit/i, "Copywriter"], [/\bbrand(ing)?\b/i, "Brand Manager"],
  [/\bcampaign/i, "Campaign Manager"], [/\bpartnerships?\b/i, "Partnerships Manager"], [/\bgrowth\b/i, "Growth Marketer"],
  [/\bmarketing\b/i, "Marketing Manager"], [/\bsales\b/i, "Sales Executive"], [/\badministrator\b/i, "System Administrator"],
  [/\b(operations|ops)\b/i, "Operations Manager"], [/\bengineer\b/i, "Software Engineer"],
];
/** One-word or vague role names that lose to a more specific other spelling ("Talent Acquisition Partner" is a Recruiter). */
const GENERIC_ROLES = new Set(["partner", "analyst", "senior associate", "associate partner", "editor", "producer", "senior consultant", "associate consultant",
  "architect", "automation engineer", "research scientist", "research associate", "research assistant", "writer", "author", "publisher", "influencer",
  "trader", "founder", "contractor", "volunteer", "veteran", "managing director", "entrepreneur"]);

/** The Cohort role for a job title: the longest role name found in the title, else a known other spelling (JI4). */
export function matchRole(lists: Lists, title: string): number | null {
  const t = title.replace(/\(.*?\)/g, " ");
  let best: { id: number; name: string } | null = null;
  for (const r of lists.roles) if (r.re.test(t) && (!best || r.name.length > best.name.length)) best = r;
  if (best && !GENERIC_ROLES.has(best.name.toLowerCase())) return best.id;
  for (const [re, name] of ROLE_SYNONYMS) if (re.test(t)) return lists.roleByName.get(name.toLowerCase()) ?? best?.id ?? null;
  return best?.id ?? null;
}

/**
 * Lines an employer pastes into most of its ads ("About us", benefits, legal notes). They name skills the job does not need,
 * so they are left out of skill matching (HF6). Counted per role and per distinct ad, because one ad is often posted many times.
 */
export function boilerplateLines(ads: { roleId: number; description: string }[]): Set<string> {
  const rolesByLine = new Map<string, Set<number>>();
  for (const ad of new Map(ads.map((a) => [a.description, a])).values()) {
    for (const line of ad.description.split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (!rolesByLine.has(line)) rolesByLine.set(line, new Set());
      rolesByLine.get(line)!.add(ad.roleId);
    }
  }
  const needed = Math.max(3, new Set(ads.map((a) => a.roleId)).size / 3);
  return new Set([...rolesByLine].filter(([, roles]) => roles.size >= needed).map(([line]) => line));
}

/** Sets the skills of one board's open jobs from their ads. Jobs an admin has edited keep the skills they have. */
async function refreshSkills(db: Sql, source: { id: string; employer_name: string }, lists: Lists) {
  const jobs = await db<{ id: string; title: string; description: string; role_id: number; edited: boolean; skill_ids: number[] }[]>`
    SELECT j.id, j.title, j.description, j.role_id,
      EXISTS (SELECT 1 FROM audit_log a WHERE a.target_type = 'job' AND a.target_id = j.id::text AND a.action = 'platform_job.update') AS edited,
      ARRAY(SELECT js.skill_id FROM job_skills js WHERE js.job_id = j.id) AS skill_ids
    FROM jobs j WHERE j.source_id = ${source.id} AND j.status = 'open'`;
  const common = boilerplateLines(jobs.map((j) => ({ roleId: j.role_id, description: j.description })));
  // The employer's own name is in every ad, so it says nothing about the job (MongoDB, Databricks).
  const own = lists.skills.find((s) => s.name.toLowerCase() === source.employer_name.toLowerCase())?.id;
  for (const j of jobs) {
    if (j.edited) continue;
    const text = j.description.split("\n").filter((l) => !common.has(l.trim())).join("\n");
    const ids = matchSkills(lists, `${j.title}\n${text}`, own);
    if (ids.length === j.skill_ids.length && ids.every((id) => j.skill_ids.includes(id))) continue;
    await db.begin(async (tx) => {
      await tx`DELETE FROM job_skills WHERE job_id = ${j.id}`;
      if (ids.length) await tx`INSERT INTO job_skills ${tx(ids.map((skill_id) => ({ job_id: j.id, skill_id })))}`;
    });
  }
}

export function matchSkills(lists: Lists, text: string, except?: number): number[] {
  const hits: { id: number; at: number }[] = [];
  for (const s of lists.skills) {
    if (s.id === except) continue;
    const m = s.re.exec(text);
    if (m) hits.push({ id: s.id, at: m.index });
  }
  return hits.sort((a, b) => a.at - b.at).slice(0, 12).map((h) => h.id);
}

/** Experience range: from the description ("3-5 years", "5+ years"), else from the title's seniority (JI5). */
export function guessExperience(title: string, description: string, level?: string | null): [number, number] {
  const range = /(\d{1,2})\s*(?:\+\s*)?(?:-|–|to)\s*(\d{1,2})\s*\+?\s*(?:years|yrs)/i.exec(description);
  if (range) {
    const a = Number(range[1]), b = Number(range[2]);
    if (a <= b && b <= 40) return [a, b];
  }
  const plus = /(\d{1,2})\s*\+?\s*(?:years|yrs)(?:'|’)?\s*(?:of\s+)?(?:\w+\s+){0,3}experience/i.exec(description);
  if (plus && Number(plus[1]) <= 30) return [Number(plus[1]), Number(plus[1]) + 5];
  const t = `${title} ${level ?? ""}`.toLowerCase();
  if (/\bintern(ship)?\b/.test(t)) return [0, 1];
  if (/\b(junior|graduate|fresher|trainee|entry[_ -]level|associate|apprentice)\b/.test(t)) return [0, 2];
  if (/\b(vp|vice president|director|head|chief|executive)\b/.test(t)) return [10, 20];
  if (/\b(principal|staff|lead|architect)\b/.test(t)) return [7, 12];
  if (/\b(senior|sr\.?|manager|mid_senior_level)\b/.test(t)) return [4, 8];
  return [1, 6];
}

function employmentType(commitment: string, title: string): "full_time" | "contract" | "intern" {
  const t = `${commitment} ${title}`.toLowerCase();
  if (/\bintern(ship)?\b/.test(t)) return "intern";
  if (/\b(contract|contractor|temporary|temp|fixed[- ]term|freelance)\b/.test(t)) return "contract";
  return "full_time";
}

// ---- Running an import -----------------------------------------------------------------------------------------------
export interface ImportResult { ok: boolean; seen: number; added: number; closed: number; reopened: number; skipped: number; error?: string }

async function importActor(db: Db, createdBy: string | null): Promise<string | null> {
  if (createdBy) {
    const [u] = await db`SELECT id FROM users WHERE id = ${createdBy} AND platform_role = 'admin' AND status = 'active'`;
    if (u) return createdBy;
  }
  const [a] = await db<{ id: string }[]>`SELECT id FROM users WHERE platform_role = 'admin' AND status = 'active' ORDER BY created_at LIMIT 1`;
  return a?.id ?? null;
}

/** Reads one board and brings Cohort's listed jobs for it in step. A failed read changes no job. */
export async function importSource(db: Sql, sourceId: string, get: FetchJson = defaultFetchJson): Promise<ImportResult> {
  const [src] = await db`SELECT * FROM job_sources WHERE id = ${sourceId}`;
  if (!src) throw new Error("Unknown job source");
  const r: ImportResult = { ok: true, seen: 0, added: 0, closed: 0, reopened: 0, skipped: 0 };
  try {
    const actor = await importActor(db, src.created_by);
    if (!actor) throw new Error("No platform admin account to list the jobs under");
    const postings = await readBoard(src.ats, src.board, get);
    const lists = await loadLists(db);
    const companyId = await platformCompanyId(db);
    const existing = new Map<string, { id: string; status: string; source_gone_at: Date | null }>();
    for (const j of await db`SELECT id, external_id, status, source_gone_at FROM jobs WHERE source_id = ${src.id}`) existing.set(j.external_id, j as any);
    const onBoard = new Set(postings.map((p) => p.externalId));
    const autoClose = `${LIMITS.jobAutoCloseDays} days`;

    for (const p of postings) {
      const locationIds = matchLocations(lists, p.locations, p.workplace);
      if (!locationIds.length) continue; // not in India
      const roleId = matchRole(lists, p.title);
      if (!roleId) { r.skipped++; continue; }
      r.seen++;
      const ex = existing.get(p.externalId);
      if (ex) {
        if (ex.status === "open") {
          // Still listed by the employer: keep it open (JI6).
          await db`UPDATE jobs SET expires_at = now() + ${autoClose}::interval WHERE id = ${ex.id} AND expires_at < now() + ${autoClose}::interval - interval '1 day'`;
        } else if (ex.status === "auto_closed" || (ex.status === "finalized" && ex.source_gone_at)) {
          await db`UPDATE jobs SET status = 'open', finalized_at = NULL, source_gone_at = NULL, expires_at = now() + ${autoClose}::interval, updated_at = now() WHERE id = ${ex.id}`;
          await audit(db, null, "platform_job.import_reopen", "job", ex.id, { status: ex.status }, { status: "open", source: src.employer_name });
          r.reopened++;
        }
        continue; // closed or deleted by an admin: leave it
      }
      if (r.added >= MAX_NEW_PER_RUN) continue;
      let description = (await p.description()).slice(0, 20000);
      if (description.length < 30) description = `${p.title} at ${src.employer_name}. Read the full job description on ${src.employer_name}'s site.`;
      const [expMin, expMax] = guessExperience(p.title, description, p.level);
      await db.begin(async (tx) => {
        const [j] = await tx<{ id: string }[]>`
          INSERT INTO jobs (company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max, openings,
            salary_min, salary_max, visa_sponsorship, hiring_foreigners, relocation_support, hiring_type, employer_name, apply_url,
            status, published_at, expires_at, source_id, external_id)
          VALUES (${companyId}, ${actor}, ${p.title.trim().slice(0, 160)}, ${roleId}, ${description}, ${p.workplace ?? "onsite"},
            ${employmentType(p.commitment, p.title)}, ${expMin}, ${expMax}, 1, NULL, NULL, NULL, NULL, NULL, 'direct', ${src.employer_name}, ${p.url},
            'open', now(), now() + ${autoClose}::interval, ${src.id}, ${p.externalId})
          ON CONFLICT DO NOTHING RETURNING id`;
        if (!j) return;
        await tx`INSERT INTO job_locations ${tx(locationIds.map((location_id) => ({ job_id: j.id, location_id })))}`;
        await audit(tx, null, "platform_job.import", "job", j.id, null, { source: src.employer_name, board: `${src.ats}/${src.board}`, externalId: p.externalId, url: p.url });
        r.added++;
      });
    }

    await refreshSkills(db, { id: src.id, employer_name: src.employer_name }, lists);

    // Taken down by the employer: close it here too (JI7).
    for (const [ext, j] of existing) {
      if (j.status !== "open" || onBoard.has(ext)) continue;
      await db`UPDATE jobs SET status = 'finalized', finalized_at = now(), source_gone_at = now(), updated_at = now() WHERE id = ${j.id}`;
      await audit(db, null, "platform_job.import_close", "job", j.id, { status: "open" }, { status: "finalized", reason: "removed from the employer's board" });
      r.closed++;
    }
  } catch (e: any) {
    r.ok = false;
    r.error = String(e?.name === "TimeoutError" ? "The board did not answer in time" : e?.message ?? e).slice(0, 300);
  }
  await db`UPDATE job_sources SET last_run_at = now(), last_ok = ${r.ok}, last_error = ${r.error ?? null},
    last_seen = ${r.ok ? r.seen : null}, last_added = ${r.added}, last_closed = ${r.closed}, last_skipped = ${r.ok ? r.skipped : null}
    WHERE id = ${src.id}`;
  return r;
}

/** Imports every active board not read in the last day. Each board is claimed first, so two processes never read it twice. */
export async function runDueImports(db: Sql, get: FetchJson = defaultFetchJson) {
  const due = await db<{ id: string }[]>`SELECT id FROM job_sources WHERE active
    AND (last_run_at IS NULL OR last_run_at < now() - ${IMPORT_EVERY_HOURS + " hours"}::interval) ORDER BY last_run_at NULLS FIRST`;
  const results: Record<string, ImportResult> = {};
  for (const { id } of due) {
    const [claimed] = await db`UPDATE job_sources SET last_run_at = now() WHERE id = ${id}
      AND (last_run_at IS NULL OR last_run_at < now() - ${IMPORT_EVERY_HOURS + " hours"}::interval) RETURNING id`;
    if (claimed) results[id] = await importSource(db, id, get);
  }
  return results;
}

/** When the next board is due, so the timer only touches the database then (Neon's free plan bills awake time). */
async function nextDueAt(db: Sql): Promise<number> {
  const [r] = await db<{ at: Date | null }[]>`SELECT min(coalesce(last_run_at, '-infinity'::timestamptz)) + ${IMPORT_EVERY_HOURS + " hours"}::interval AS at FROM job_sources WHERE active`;
  return r?.at ? Math.max(r.at.getTime(), 0) : Date.now() + IMPORT_EVERY_HOURS * 3_600_000;
}

/** Starts the daily import inside the API process (the free host runs no separate worker). JOB_IMPORT=off turns it off. */
export function startImportTimer(db: Sql, log: (o: object) => void = (o) => console.log(JSON.stringify(o))) {
  let running = false;
  let dueAt = 0; // unknown until the first check
  const tick = async () => {
    if (running || Date.now() < dueAt) return;
    running = true;
    try {
      const r = await runDueImports(db);
      const runs = Object.values(r);
      if (runs.length) log({ msg: "job import", boards: runs.length, added: runs.reduce((s, x) => s + x.added, 0), closed: runs.reduce((s, x) => s + x.closed, 0), failed: runs.filter((x) => !x.ok).length });
      dueAt = await nextDueAt(db);
    } catch (e) {
      console.error("job import failed", e);
      dueAt = Date.now() + 3_600_000;
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 10 * 60_000).unref();
}
