/**
 * Sign up with a CV or a LinkedIn profile PDF (Ritwick, 21 Dec).
 *
 * The file is read in memory and never stored (DECISIONS CV3). We pull out the text, find the usual sections
 * (experience, education, skills, certifications, summary) and return a draft. Nothing reaches the profile
 * until the person checks the draft on the review page and saves it (POST /me/import).
 *
 * LinkedIn's "Save to PDF" profile has a fixed layout (Contact, Top Skills, Certifications in a side column;
 * name, headline, location, Summary, Experience, Education in the main column), so it is read more precisely.
 * Any other CV is read with general rules; the review page is where the person fixes what we got wrong.
 */
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { CV_TYPES } from "@connect/shared";
import type { Db } from "../db/index.js";
import { badRequest } from "./errors.js";

export type CvType = (typeof CV_TYPES)[number];
export const isCvType = (t: string | undefined): t is CvType => !!t && (CV_TYPES as readonly string[]).includes(t.split(";")[0].trim());

// ---- Text extraction -------------------------------------------------------------------------

/** Lines of text in reading order. PDFs keep the order the file draws them in, which keeps columns apart. */
export async function extractLines(file: Buffer, contentType: string): Promise<string[]> {
  const type = contentType.split(";")[0].trim();
  let text = "";
  try {
    if (type === "application/pdf") {
      if (file.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("not a pdf");
      const pdf = await getDocumentProxy(new Uint8Array(file));
      const out: string[] = [];
      for (let i = 1; i <= Math.min(pdf.numPages, 15); i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        let line = "";
        let lastY: number | null = null;
        for (const it of content.items as any[]) {
          if (typeof it.str !== "string") continue;
          const y = it.transform?.[5] ?? null;
          if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && line.trim()) {
            out.push(line);
            line = "";
          }
          line += it.str;
          lastY = y;
          if (it.hasEOL) {
            out.push(line);
            line = "";
            lastY = null;
          }
        }
        if (line.trim()) out.push(line);
      }
      await (pdf as any).cleanup?.();
      text = out.join("\n");
      if (!text.trim()) {
        // Some PDFs only give text through the simpler path.
        const r = await extractText(new Uint8Array(file), { mergePages: true });
        text = Array.isArray(r.text) ? r.text.join("\n") : r.text;
      }
    } else {
      if (file.subarray(0, 2).toString("latin1") !== "PK") throw new Error("not a docx");
      const r = await mammoth.extractRawText({ buffer: file });
      text = r.value;
    }
  } catch (e) {
    if (process.env.CV_DEBUG) console.error(e);
    throw badRequest("We could not read that file. Upload your CV as a PDF or Word (.docx) file, or your LinkedIn profile PDF.");
  }
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[\u00a0\t]+/g, " ").replace(/\s{2,}/g, " ").trim())
    .filter((l) => l && !/^page \d+ of \d+$/i.test(l));
  if (lines.join("").length < 40) {
    throw badRequest("We could not find any text in that file. If it is a scanned image, upload a PDF or Word version of your CV instead.");
  }
  return lines;
}

// ---- Dates ------------------------------------------------------------------------------------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const POINT = `(?:${MONTH_RE}\\.?,?\\s+\\d{4}|\\d{1,2}[/.-]\\d{4}|\\d{4})`;
const NOW = "(?:present|current|now|till date|to date|ongoing|today)";
const RANGE_RE = new RegExp(`(${POINT})\\s*(?:-|–|—|to|till|until)\\s*(${POINT}|${NOW})`, "i");
const DURATION_ONLY_RE = /^\(?\s*(?:less than a year|\d+\s+years?(?:\s+\d+\s+months?)?|\d+\s+months?)\s*\)?$/i;

/** "Jan 2020", "01/2020", "2020" -> "2020-01-01" (a bare year counts from January). */
export function toIsoMonth(s: string): string | null {
  const t = s.trim().toLowerCase().replace(/[.,]/g, " ");
  let m = t.match(new RegExp(`^(${MONTH_RE})\\s+(\\d{4})$`, "i"));
  if (m) return `${m[2]}-${String(MONTHS.indexOf(m[1].slice(0, 3)) + 1).padStart(2, "0")}-01`;
  m = t.match(/^(\d{1,2})[/-](\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${m[1].padStart(2, "0")}-01`;
  m = t.match(/^(\d{4})$/);
  if (m) return `${m[1]}-01-01`;
  return null;
}

function parseRange(line: string) {
  const m = line.match(RANGE_RE);
  if (!m) return null;
  const start = toIsoMonth(m[1]);
  if (!start) return null;
  const isCurrent = new RegExp(`^${NOW}$`, "i").test(m[2].trim());
  const end = isCurrent ? null : toIsoMonth(m[2]);
  if (!isCurrent && !end) return null;
  const year = +start.slice(0, 4);
  if (year < 1960 || year > new Date().getFullYear() + 1) return null;
  return { start, end: end && end < start ? null : end, isCurrent: isCurrent || (!end && !isCurrent), rest: line.replace(m[0], " ").replace(/\(.*?\)/g, " ").replace(/\s{2,}/g, " ").trim(), index: m.index ?? 0 };
}

// ---- Sections --------------------------------------------------------------------------------

type Section = "contact" | "summary" | "experience" | "education" | "skills" | "certifications" | "languages" | "other";
const HEADINGS: [Section, RegExp][] = [
  ["contact", /^(contact|contact (details|information)|personal (details|information))$/i],
  ["summary", /^(summary|about( me)?|profile|professional summary|career objective|objective|profile summary|career summary)$/i],
  ["experience", /^(experience|work experience|professional experience|employment( history)?|work history|career history|relevant experience|internships?)$/i],
  ["education", /^(education|academic (background|qualifications?|details)|educational qualifications?|qualifications?)$/i],
  ["skills", /^(top skills|skills|key skills|technical skills|core (skills|competencies)|skills? (&|and) (tools|expertise)|areas of expertise|expertise|competencies|tools( (&|and) technologies)?|technologies)$/i],
  ["certifications", /^(certifications?|certificates?|licen[cs]es (&|and) certifications|courses (&|and) certifications|certifications (&|and) courses)$/i],
  ["languages", /^(languages?)$/i],
  ["other", /^(honors[- ]awards|honou?rs|awards|achievements|projects|publications|patents|volunteer(ing)?( experience)?|interests|hobbies|references|declaration|personal projects|extra[- ]curricular( activities)?|recommendations)$/i],
];
const headingOf = (line: string): Section | null => {
  const t = line.replace(/[:|•\-–_]+$/g, "").replace(/^[•\-–_]+/, "").trim();
  if (t.length > 45) return null;
  for (const [s, re] of HEADINGS) if (re.test(t)) return s;
  return null;
};

function splitSections(lines: string[]) {
  const head: string[] = [];
  const sections: Record<Section, string[]> = { contact: [], summary: [], experience: [], education: [], skills: [], certifications: [], languages: [], other: [] };
  let cur: Section | null = null;
  for (const l of lines) {
    const h = headingOf(l);
    if (h) { cur = h; continue; }
    if (cur) sections[cur].push(l);
    else head.push(l);
  }
  return { head, sections };
}

// ---- Fields ----------------------------------------------------------------------------------

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /(\+?\d[\d\s().-]{8,16}\d)/;
const URL_RE = /(https?:\/\/|www\.|linkedin\.com)/i;
const TITLE_WORDS = /\b(engineer|developer|manager|analyst|lead|intern|consultant|designer|executive|specialist|architect|head|director|officer|associate|scientist|tester|administrator|admin|recruiter|programmer|coordinator|strategist|writer|editor|accountant|advisor|adviser|founder|co-?founder|president|vp|ceo|cto|cfo|coo|partner|trainee|representative|marketer|owner|master|sde|devops|qa|sre|chief|principal|staff|senior|junior|technician|support|operations)\b/i;
const DEGREE_RE = /\b(b\.?\s?tech|m\.?\s?tech|b\.?\s?e\b|m\.?\s?e\b|b\.?\s?sc|m\.?\s?sc|b\.?\s?com|m\.?\s?com|b\.?\s?a\b|m\.?\s?a\b|bba|mba|bca|mca|pgdm|pgdbm|ph\.?\s?d|doctorate|bachelor'?s?|master'?s?|diploma|associate'?s? degree|hsc|ssc|12th|10th|higher secondary|secondary school|post ?graduate|graduate|ca\b|cfa|llb|llm|b\.?\s?pharm|mbbs)\b/i;
const INSTITUTION_RE = /\b(university|college|institute|school|academy|iit|nit|iim|bits|vidyalaya|vidyapeeth|polytechnic)\b/i;
const LOCATION_HINT = /\b(india|remote|united states|usa|uk|united kingdom|germany|singapore|uae|dubai|canada|australia|area|region|maharashtra|karnataka|tamil nadu|telangana|delhi|haryana|gujarat|kerala|west bengal|uttar pradesh)\b/i;

export interface DraftJob { companyName: string; title: string; location: string | null; startDate: string; endDate: string | null; isCurrent: boolean; employmentType: "full_time" | "contract" | "intern" }
export interface DraftEducation { institution: string; degree: string; field: string | null; startYear: number | null; endYear: number | null }
export interface DraftCert { name: string; issuer: string | null; issuedOn: string | null }
export interface RawDraft {
  source: "cv" | "linkedin_pdf";
  name: string | null;
  email: string | null;
  phone: string | null;
  headline: string | null;
  location: string | null;
  summary: string | null;
  experience: DraftJob[];
  education: DraftEducation[];
  skills: string[];
  certifications: DraftCert[];
}

const clean = (s: string) => s.replace(/^[•\-–*·▪●◦]\s*/, "").replace(/\s{2,}/g, " ").trim();
const looksLikeName = (l: string) => /^[A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3}$/.test(l) && !TITLE_WORDS.test(l) && l.length <= 50 && !/\b(resume|curriculum|vitae|cv)\b/i.test(l);
const employmentType = (title: string): DraftJob["employmentType"] => (/\bintern(ship)?\b|\btrainee\b/i.test(title) ? "intern" : /\b(contract|contractor|freelance|consultant \(contract\))\b/i.test(title) ? "contract" : "full_time");

function isLinkedInPdf(lines: string[]) {
  const t = lines.slice(0, 60).join("\n");
  return /linkedin\.com\/in\//i.test(t) && /^(top skills|experience)$/im.test(lines.join("\n"));
}

/** LinkedIn "Save to PDF": main column starts with name, headline and location, then Summary/Experience. */
function linkedInHead(lines: string[]) {
  // The side column (Contact, Top Skills, Languages, Certifications, Honors) comes first; the name is the first
  // line after it that looks like a name and is followed by a headline. Find the line before "Summary" or "Experience".
  const idx = lines.findIndex((l) => /^(summary|experience)$/i.test(l));
  if (idx < 0) return { name: null, headline: null, location: null };
  // Walk back: location, headline (may wrap onto 2 lines), name.
  const before = lines.slice(Math.max(0, idx - 6), idx);
  let location: string | null = null;
  if (before.length && (LOCATION_HINT.test(before[before.length - 1]) || before[before.length - 1].includes(","))) location = before.pop()!;
  let nameAt = -1;
  for (let i = 0; i < before.length; i++) if (looksLikeName(before[i])) nameAt = i;
  if (nameAt < 0) return { name: null, headline: null, location };
  // Prefer the earliest name-like line that has a headline after it.
  for (let i = 0; i < before.length - 1; i++) if (looksLikeName(before[i])) { nameAt = i; break; }
  const headline = before.slice(nameAt + 1).join(" ").trim() || null;
  return { name: before[nameAt], headline, location };
}

function parseExperience(lines: string[], linkedin: boolean): DraftJob[] {
  const jobs: DraftJob[] = [];
  let lastUsed = -1;
  let groupCompany: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const r = parseRange(lines[i]);
    if (!r) continue;
    let title = "";
    let company = "";
    let used = i;
    if (r.rest && r.rest.length > 2) {
      // "Senior Engineer, Acme Corp | Jan 2020 - Present" or "Acme Corp — Engineer   2019 - 2021"
      const parts = r.rest.split(/\s+(?:\||at|@|–|—|-|,)\s+|\s*\|\s*|,\s+/i).map(clean).filter(Boolean);
      if (parts.length >= 2) {
        const ti = parts.findIndex((p) => TITLE_WORDS.test(p));
        title = ti >= 0 ? parts[ti] : parts[0];
        company = parts.filter((_, k) => k !== (ti >= 0 ? ti : 0))[0];
      } else if (parts.length === 1) {
        const prev = i - 1 > lastUsed ? clean(lines[i - 1]) : "";
        if (TITLE_WORDS.test(parts[0])) { title = parts[0]; company = prev || groupCompany || ""; }
        else { company = parts[0]; title = prev; }
        used = i;
      }
    } else {
      // Title on the line before the dates; company on the line before that (LinkedIn), unless that line is the
      // previous job's text, which means another role at the same company.
      const a = i - 1 > lastUsed ? clean(lines[i - 1]) : "";
      const b = i - 2 > lastUsed ? clean(lines[i - 2]) : "";
      const c = i - 3 > lastUsed ? clean(lines[i - 3]) : "";
      if (linkedin) {
        title = a;
        if (b && DURATION_ONLY_RE.test(b)) { company = c; groupCompany = c; }
        else if (b && !(groupCompany && (b.length > 70 || /[.;]$/.test(b)))) { company = b; groupCompany = null; }
        else company = groupCompany ?? b;
      } else {
        // General CVs: either "Title / Company / dates" or "Company / Title / dates".
        if (a && b) {
          if (TITLE_WORDS.test(a) && !TITLE_WORDS.test(b)) { title = a; company = b; }
          else if (TITLE_WORDS.test(b) && !TITLE_WORDS.test(a)) { title = b; company = a; }
          else { title = a; company = b; }
        } else { title = a || b; company = groupCompany ?? ""; }
      }
    }
    // Location on the next line (LinkedIn puts it under the dates).
    let location: string | null = null;
    const next = lines[i + 1] ? clean(lines[i + 1]) : "";
    if (next && next.length <= 60 && (LOCATION_HINT.test(next) || /^[A-Z][a-zA-Z .]+, [A-Z][a-zA-Z .]+/.test(next)) && !parseRange(next) && !/[.;]$/.test(next)) {
      location = next;
      used = i + 1;
    }
    title = title.replace(DURATION_ONLY_RE, "").slice(0, 160).trim();
    company = company.replace(DURATION_ONLY_RE, "").slice(0, 160).trim();
    lastUsed = used;
    if (!title && !company) continue;
    jobs.push({
      companyName: company || "",
      title: title || "",
      location,
      startDate: r.start,
      endDate: r.isCurrent ? null : r.end,
      isCurrent: r.isCurrent,
      employmentType: employmentType(title),
    });
  }
  return jobs.slice(0, 30);
}

function parseEducation(lines: string[], linkedin: boolean): DraftEducation[] {
  const out: DraftEducation[] = [];
  const years = (l: string) => {
    const r = parseRange(l);
    if (r) return { start: +r.start.slice(0, 4), end: r.isCurrent || !r.end ? null : +r.end.slice(0, 4) };
    const ys = [...l.matchAll(/\b(19[6-9]\d|20\d\d)\b/g)].map((m) => +m[1]);
    if (ys.length >= 2) return { start: Math.min(...ys), end: Math.max(...ys) };
    if (ys.length === 1) return { start: null, end: ys[0] };
    return null;
  };
  const strip = (l: string) => clean(l.replace(RANGE_RE, " ").replace(/\(\s*\)|·|\(\s*-\s*\)/g, " ").replace(/\b(19[6-9]\d|20\d\d)\b/g, " ").replace(/[()]/g, " ").replace(/\s{2,}/g, " ").replace(/[,|\s-–]+$/, ""));
  if (linkedin) {
    // Institution, then "Degree, Field · (2010 - 2014)".
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!/·|\(\s*\d{4}|\d{4}\s*\)/.test(l) && i + 1 < lines.length && /·|\(\s*\d{4}|\d{4}\s*\)/.test(lines[i + 1])) {
        const y = years(lines[i + 1]);
        const [degree, ...field] = strip(lines[i + 1]).split(/,\s*/);
        out.push({ institution: clean(l).slice(0, 200), degree: (degree || "").slice(0, 120), field: field.join(", ").slice(0, 120) || null, startYear: y?.start ?? null, endYear: y?.end ?? null });
        i++;
      }
    }
    if (out.length) return out.slice(0, 20);
  }
  // General CVs: a line with a degree word, an institution on the same or a nearby line, and years nearby.
  for (let i = 0; i < lines.length; i++) {
    const l = clean(lines[i]);
    if (!DEGREE_RE.test(l)) continue;
    let institution = "";
    let degreeLine = l;
    const parts = l.split(/\s*[|,–—]\s*|\s+-\s+|\s+at\s+|\s+from\s+/i).map(strip).filter(Boolean);
    const inst = parts.find((p) => INSTITUTION_RE.test(p));
    if (inst) { institution = inst; degreeLine = parts.filter((p) => p !== inst).join(", "); }
    else {
      const near = [lines[i + 1], lines[i - 1]].map((x) => (x ? clean(x) : "")).find((x) => x && INSTITUTION_RE.test(x) && !DEGREE_RE.test(x));
      if (near) institution = strip(near);
    }
    const y = years(l) ?? (lines[i + 1] ? years(lines[i + 1]) : null) ?? (lines[i - 1] ? years(lines[i - 1]) : null);
    const [degree, ...field] = strip(degreeLine).split(/\s+in\s+|,\s*/i);
    if (!degree) continue;
    out.push({ institution: institution.slice(0, 200), degree: degree.slice(0, 120), field: field.join(", ").slice(0, 120) || null, startYear: y?.start ?? null, endYear: y?.end ?? null });
  }
  return out.slice(0, 20);
}

const KNOWN_ISSUERS: [RegExp, string][] = [
  [/\b(aws|amazon web services)\b/i, "Amazon Web Services"], [/\b(azure|microsoft)\b/i, "Microsoft"], [/\b(google|gcp)\b/i, "Google"],
  [/\bsalesforce\b/i, "Salesforce"], [/\b(cisco|ccna|ccnp)\b/i, "Cisco"], [/\b(pmp|capm|pmi)\b/i, "PMI"], [/\b(csm|cspo|scrum alliance)\b/i, "Scrum Alliance"],
  [/\b(psm|pspo|scrum\.org)\b/i, "Scrum.org"], [/\boracle\b/i, "Oracle"], [/\bcomptia\b/i, "CompTIA"], [/\bhubspot\b/i, "HubSpot"], [/\b(meta|facebook)\b/i, "Meta"],
  [/\b(kubernetes|cka|ckad)\b/i, "The Linux Foundation"], [/\bitil\b/i, "AXELOS"], [/\b(cfa)\b/i, "CFA Institute"], [/\bsix sigma\b/i, "IASSC"], [/\bsap\b/i, "SAP"],
];

function parseCerts(lines: string[]): DraftCert[] {
  const out: DraftCert[] = [];
  for (const raw of lines) {
    const l = clean(raw);
    if (!l || l.length > 160 || URL_RE.test(l) || /^(credential id|issued|expires|see credential)/i.test(l) || DURATION_ONLY_RE.test(l)) continue;
    const date = l.match(new RegExp(`(${MONTH_RE}\\.?,?\\s+\\d{4}|\\b(19|20)\\d\\d\\b)`, "i"));
    const name = clean(l.replace(/\(.*?\)/g, " ").replace(new RegExp(`(issued|completed)?\\s*:?\\s*${MONTH_RE}\\.?,?\\s+\\d{4}`, "ig"), " ").replace(/\b(19|20)\d\d\b/g, " ").replace(/[-–|,]\s*$/, ""));
    if (name.length < 3) continue;
    const issuer = KNOWN_ISSUERS.find(([re]) => re.test(name))?.[1] ?? null;
    out.push({ name: name.slice(0, 200), issuer, issuedOn: date ? toIsoMonth(date[1]) : null });
  }
  return out.slice(0, 30);
}

function parseSkillWords(lines: string[]): string[] {
  return lines
    .flatMap((l) => l.replace(/^[^:]{1,30}:\s*/, "").split(/\s*[,|•·;/]\s*|\s{2,}/))
    .map(clean)
    .filter((s) => s.length >= 1 && s.length <= 60);
}

/** Reads a CV's lines into a draft. Pure: no database. */
export function parseCv(lines: string[]): RawDraft {
  const linkedin = isLinkedInPdf(lines);
  const { head, sections } = splitSections(lines);
  const all = lines.join("\n");
  const email = all.match(EMAIL_RE)?.[0]?.toLowerCase() ?? null;
  const phoneLine = lines.find((l) => PHONE_RE.test(l) && !RANGE_RE.test(l) && /\d{10}|\d[\d\s-]{9,}/.test(l.replace(/[^\d\s-+]/g, "")));
  const phone = phoneLine?.match(PHONE_RE)?.[1]?.replace(/\s{2,}/g, " ").trim() ?? null;

  let name: string | null = null;
  let headline: string | null = null;
  let location: string | null = null;
  if (linkedin) ({ name, headline, location } = linkedInHead(lines));
  if (!name) {
    const top = head.filter((l) => !EMAIL_RE.test(l) && !URL_RE.test(l) && !(PHONE_RE.test(l) && /\d{6,}/.test(l.replace(/\D/g, ""))));
    const ni = top.findIndex(looksLikeName);
    if (ni >= 0) {
      name = top[ni];
      const h = top[ni + 1];
      if (!headline && h && h.length <= 160 && !LOCATION_HINT.test(h)) headline = h;
    }
  }
  if (!location) {
    // "email | phone | Mumbai, India" under the name.
    const parts = head.slice(0, 8).flatMap((l) => l.split(/\s*[|•·]\s*/));
    location = parts.find((p) => LOCATION_HINT.test(p) && p.length <= 80 && !EMAIL_RE.test(p) && !/\d{3}/.test(p) && !URL_RE.test(p)) ?? null;
  }
  if (linkedin) {
    // The main column's name, headline and location come right after the side column, so drop them from it.
    const drop = new Set([name, headline, location].filter(Boolean));
    for (const k of ["certifications", "skills", "languages", "other", "contact"] as const) sections[k] = sections[k].filter((l) => !drop.has(l) && !(headline ?? "").includes(l));
  }
  // In LinkedIn PDFs the main column's Summary can be mixed with side-column text; it is the longer lines.
  const summary = sections.summary.join(" ").replace(/\s{2,}/g, " ").trim().slice(0, 1000) || null;

  // LinkedIn lists education and experience in the main column; its "Top Skills" has only three entries,
  // so skills are also found by name anywhere in the text (see resolveDraft).
  return {
    source: linkedin ? "linkedin_pdf" : "cv",
    name: name ? name.slice(0, 100) : null,
    email,
    phone: phone && phone.replace(/\D/g, "").length >= 10 ? phone.slice(0, 30) : null,
    headline: headline ? headline.slice(0, 160) : null,
    location: location ? location.slice(0, 160) : null,
    summary,
    experience: parseExperience(sections.experience.length ? sections.experience : lines, linkedin),
    education: parseEducation(sections.education, linkedin),
    skills: parseSkillWords(sections.skills),
    certifications: parseCerts(sections.certifications),
  };
}

// ---- Matching against Cohort's lists --------------------------------------------------------

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9+#.]+/g, " ").replace(/\.+(\s|$)/g, " ").trim();
const companyKey = (s: string) => norm(s).replace(/\b(private|pvt|ltd|limited|inc|llc|llp|corp|corporation|co|company|technologies|technology|solutions|services|india)\b\.?/g, " ").replace(/[.\s]+/g, " ").trim();

/**
 * Adds what Cohort knows: skills and certifications from our lists, the city, and which companies are
 * already on Cohort (those jobs can go to the company for approval instead of staying "Pending verification").
 */
export async function resolveDraft(db: Db, raw: RawDraft, fullText: string) {
  const skills = await db<{ id: number; name: string }[]>`SELECT id, name FROM skills WHERE active`;
  const byName = new Map(skills.map((s) => [norm(s.name), s]));
  const found = new Map<number, { id: number; name: string }>();
  const unmatched: string[] = [];
  for (const w of raw.skills) {
    const s = byName.get(norm(w));
    if (s) found.set(s.id, s);
    else if (w.length <= 40 && !unmatched.includes(w)) unmatched.push(w);
  }
  // Skill names anywhere in the text. Short names only when written in capitals ("AWS", "SQL"), so "Go" or "R"
  // do not match ordinary words.
  const text = ` ${norm(fullText)} `;
  const words = new Set(fullText.split(/[^A-Za-z0-9+#]+/));
  for (const s of skills) {
    const n = norm(s.name);
    if (n.length >= 4 ? text.includes(` ${n} `) : s.name.length >= 3 && s.name === s.name.toUpperCase() && words.has(s.name)) found.set(s.id, s);
  }

  const catalog = await db<{ id: number; name: string; issuer: string }[]>`SELECT id, name, issuer FROM cert_catalog WHERE active`;
  const certs = raw.certifications.map((c) => {
    const k = norm(c.name);
    const m = catalog.find((x) => norm(x.name) === k) ?? catalog.find((x) => norm(x.name).length >= 8 && (k.includes(norm(x.name)) || norm(x.name).includes(k)));
    return { catalogId: m?.id ?? null, name: m?.name ?? c.name, issuer: m?.issuer ?? c.issuer ?? "", issuedOn: c.issuedOn };
  });

  let location: { id: number; name: string } | null = null;
  if (raw.location) {
    const locs = await db<{ id: number; name: string }[]>`SELECT id, name FROM locations WHERE active ORDER BY length(name) DESC`;
    const l = ` ${norm(raw.location)} `;
    location = locs.find((x) => l.includes(` ${norm(x.name)} `)) ?? null;
  }

  const names = [...new Set(raw.experience.map((j) => j.companyName).filter(Boolean))];
  const onCohort = names.length
    ? await db<{ id: string; name: string; verification_status: string }[]>`SELECT id, name, verification_status FROM companies WHERE status = 'active' AND type IN ('company','agency')`
    : [];
  const companyMatch = (n: string) => {
    const k = companyKey(n);
    const c = k ? onCohort.find((x) => companyKey(x.name) === k) : undefined;
    return c ? { id: c.id, name: c.name, verified: c.verification_status === "verified" } : null;
  };

  return {
    source: raw.source,
    name: raw.name,
    email: raw.email,
    phone: raw.phone,
    headline: raw.headline,
    location: location ?? null,
    locationText: raw.location,
    summary: raw.summary,
    experience: raw.experience.map((j) => ({ ...j, companyOnCohort: j.companyName ? companyMatch(j.companyName) : null })),
    education: raw.education,
    skills: [...found.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30),
    unmatchedSkills: unmatched.slice(0, 20),
    certifications: certs,
  };
}
export type ImportDraft = Awaited<ReturnType<typeof resolveDraft>>;

export async function readCv(db: Db, file: Buffer, contentType: string) {
  const lines = await extractLines(file, contentType);
  return resolveDraft(db, parseCv(lines), lines.join("\n"));
}
