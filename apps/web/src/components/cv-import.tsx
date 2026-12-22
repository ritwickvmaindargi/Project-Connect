"use client";
/**
 * Sign up with LinkedIn or a CV (Ritwick, 21 Dec). LinkedIn's sign-in gives name, email and photo; work history,
 * education, skills and certifications come from a CV or the LinkedIn profile PDF, which the person reviews first.
 */
import { useEffect, useRef, useState } from "react";
import { CV_TYPES, EMPLOYMENT_TYPES, LIMITS, OUTSIDE_ENTRY_LABEL } from "@connect/shared";
import { api, ApiError, safeNext } from "@/lib/api";
import { Badge, Button, Checkbox, Select, TextArea, TextInput } from "./ui";
import { label } from "./status";

export interface Draft {
  source: "cv" | "linkedin_pdf";
  name: string | null;
  email: string | null;
  phone: string | null;
  headline: string | null;
  location: { id: number; name: string } | null;
  locationText: string | null;
  summary: string | null;
  experience: { companyName: string; title: string; location: string | null; startDate: string; endDate: string | null; isCurrent: boolean; employmentType: string; companyOnCohort: { id: string; name: string; verified: boolean } | null }[];
  education: { institution: string; degree: string; field: string | null; startYear: number | null; endYear: number | null }[];
  skills: { id: number; name: string }[];
  unmatchedSkills: string[];
  certifications: { catalogId: number | null; name: string; issuer: string; issuedOn: string | null }[];
}

const KEY = "cohort.importDraft";
export const saveDraft = (d: Draft) => sessionStorage.setItem(KEY, JSON.stringify(d));
export const loadDraft = (): Draft | null => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { return null; }
};
export const clearDraft = () => sessionStorage.removeItem(KEY);

/** Sends the file as the raw body. The server reads it and drops it; nothing is stored. */
export async function readCvFile(file: File): Promise<Draft> {
  const type = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : file.name.toLowerCase().endsWith(".docx") ? CV_TYPES[1] : "");
  if (!(CV_TYPES as readonly string[]).includes(type)) throw new ApiError(400, "bad_request", "Upload a PDF or Word (.docx) file");
  if (file.size > LIMITS.cvMaxBytes) throw new ApiError(400, "bad_request", "The file can be up to 5 MB");
  const res = await fetch("/api/import/cv", { method: "POST", credentials: "same-origin", headers: { "content-type": type, "x-connect-csrf": "1" }, body: file });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "error", data?.error?.message ?? (res.status === 413 ? "The file can be up to 5 MB" : "We could not read that file"));
  return data as Draft;
}

export function CvPickButton({ onPick, busy, children, variant = "secondary" }: { onPick: (f: File) => void; busy?: boolean; children: React.ReactNode; variant?: "primary" | "secondary" }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPick(f); }} />
      <Button type="button" variant={variant} busy={busy} className="w-full" onClick={() => ref.current?.click()}>{children}</Button>
    </>
  );
}

export function LinkedInMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" className="shrink-0"><rect width="24" height="24" rx="4" fill="#0A66C2" /><path fill="#fff" d="M7.1 9.5h2.6V18H7.1zM8.4 5.4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3M11.3 9.5h2.5v1.2c.4-.7 1.3-1.4 2.6-1.4 2.7 0 3.2 1.8 3.2 4.1V18H17v-4c0-1 0-2.2-1.4-2.2s-1.6 1-1.6 2.1V18h-2.6z" /></svg>
  );
}

/** Shown only when the LinkedIn keys are set on the server. */
export function useLinkedInEnabled() {
  const [on, setOn] = useState(false);
  useEffect(() => { api<{ linkedin: boolean }>("/auth/providers").then((p) => setOn(p.linkedin)).catch(() => {}); }, []);
  return on;
}

/** Keeps ?next= (e.g. back to a job) through the LinkedIn round trip. */
export function LinkedInButton({ children }: { children: React.ReactNode }) {
  const [href, setHref] = useState("/api/auth/linkedin/start");
  useEffect(() => { const n = safeNext(); if (n) setHref(`/api/auth/linkedin/start?next=${encodeURIComponent(n)}`); }, []);
  return (
    <a href={href} className="flex w-full items-center justify-center gap-2 rounded-md border border-line bg-white px-4 py-2 text-sm font-medium hover:bg-canvas">
      <LinkedInMark /> {children}
    </a>
  );
}

export function LinkedInPdfHelp() {
  return (
    <details className="rounded-md bg-canvas px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-brand-800">How do I get my LinkedIn profile as a PDF?</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
        <li>On a computer, open linkedin.com and go to your own profile.</li>
        <li>Under your name, click <b>Resources</b> (or <b>More</b>), then <b>Save to PDF</b>.</li>
        <li>Upload that file here. LinkedIn does not share your work history with other sites directly, so this is the way to bring it over.</li>
      </ol>
    </details>
  );
}

export const draftCounts = (d: Draft) =>
  [
    d.experience.length && `${d.experience.length} job${d.experience.length > 1 ? "s" : ""}`,
    d.education.length && `${d.education.length} education entr${d.education.length > 1 ? "ies" : "y"}`,
    d.skills.length && `${d.skills.length} skill${d.skills.length > 1 ? "s" : ""}`,
    d.certifications.length && `${d.certifications.length} certification${d.certifications.length > 1 ? "s" : ""}`,
  ].filter(Boolean).join(", ");

// ---- Review -------------------------------------------------------------------------------------

type Job = Draft["experience"][number] & { keep: boolean };
type Edu = { institution: string; degree: string; field: string; startYear: string; endYear: string; keep: boolean };
type Cert = { catalogId: number | null; name: string; issuer: string; issuedOn: string; keep: boolean };
const typeOptions = EMPLOYMENT_TYPES.map((t) => ({ value: t, label: label("employmentType", t) }));

/** The person checks every part before anything is added. Work history goes in as Pending verification. */
export function ImportReview({ draft, canAddWork, stageLabel, onSaved, onCancel }: { draft: Draft; canAddWork: boolean; stageLabel: string; onSaved: (added: any) => void; onCancel: () => void }) {
  const [useHeadline, setUseHeadline] = useState(!!draft.headline);
  const [headline, setHeadline] = useState(draft.headline ?? "");
  const [useSummary, setUseSummary] = useState(!!draft.summary);
  const [summary, setSummary] = useState(draft.summary ?? "");
  const [usePhone, setUsePhone] = useState(!!draft.phone);
  const [useLocation, setUseLocation] = useState(!!draft.location);
  const [jobs, setJobs] = useState<Job[]>(draft.experience.map((j) => ({ ...j, keep: canAddWork && !!j.companyName && !!j.title })));
  const [edu, setEdu] = useState<Edu[]>(draft.education.map((e) => ({ institution: e.institution, degree: e.degree, field: e.field ?? "", startYear: e.startYear ? String(e.startYear) : "", endYear: e.endYear ? String(e.endYear) : "", keep: !!e.institution && !!e.degree && !!e.startYear })));
  const [certs, setCerts] = useState<Cert[]>(draft.certifications.map((c) => ({ catalogId: c.catalogId, name: c.name, issuer: c.issuer, issuedOn: c.issuedOn ?? "", keep: !!c.issuedOn && !!c.issuer })));
  const [skillIds, setSkillIds] = useState<number[]>(draft.skills.map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setJob = (i: number, p: Partial<Job>) => setJobs(jobs.map((j, k) => (k === i ? { ...j, ...p } : j)));
  const setE = (i: number, p: Partial<Edu>) => setEdu(edu.map((j, k) => (k === i ? { ...j, ...p } : j)));
  const setC = (i: number, p: Partial<Cert>) => setCerts(certs.map((j, k) => (k === i ? { ...j, ...p } : j)));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api("/me/import", {
        body: {
          source: draft.source,
          headline: useHeadline ? headline || null : null,
          summary: useSummary ? summary || null : null,
          phone: usePhone ? draft.phone : null,
          locationId: useLocation ? draft.location?.id ?? null : null,
          skillIds,
          experience: canAddWork ? jobs.filter((j) => j.keep).map((j) => ({ companyName: j.companyName, title: j.title, employmentType: j.employmentType, location: j.location || null, startDate: j.startDate, endDate: j.isCurrent ? null : j.endDate || null, isCurrent: j.isCurrent })) : [],
          education: edu.filter((e) => e.keep).map((e) => ({ institution: e.institution, degree: e.degree, field: e.field || null, startYear: Number(e.startYear), endYear: e.endYear ? Number(e.endYear) : null })),
          certifications: certs.filter((c) => c.keep).map((c) => ({ catalogId: c.catalogId, name: c.name, issuer: c.issuer, issuedOn: c.issuedOn })),
        },
      });
      onSaved(r.added);
    } catch (e: any) {
      const d = Array.isArray(e?.details) ? e.details[0] : null;
      setError(d?.field ? `${e.message}: check ${String(d.field).replace(/\./g, " ")}` : e?.message ?? "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const month = (d: string | null) => (d ? d.slice(0, 7) : "");
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="font-semibold text-brand-800">About you</h2>
        {draft.headline != null && (
          <div><Checkbox label="Use this headline" checked={useHeadline} onChange={(e) => setUseHeadline(e.target.checked)} />
            {useHeadline && <TextInput label="Headline" value={headline} maxLength={160} onChange={(e) => setHeadline(e.target.value)} />}</div>
        )}
        {draft.summary != null && (
          <div><Checkbox label="Use this summary" checked={useSummary} onChange={(e) => setUseSummary(e.target.checked)} />
            {useSummary && <TextArea label="Summary" value={summary} maxLength={LIMITS.summaryMax} rows={4} onChange={(e) => setSummary(e.target.value)} />}</div>
        )}
        {draft.location && <Checkbox label={<>City: <b>{draft.location.name}</b></>} checked={useLocation} onChange={(e) => setUseLocation(e.target.checked)} />}
        {draft.phone && <Checkbox label={<>Phone: <b>{draft.phone}</b> <span className="text-muted">(only you and companies you apply to see it)</span></>} checked={usePhone} onChange={(e) => setUsePhone(e.target.checked)} />}
        {draft.headline == null && draft.summary == null && !draft.location && !draft.phone && <p className="text-sm text-muted">We did not find a headline, summary or city.</p>}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-brand-800">Work history</h2>
        {!canAddWork ? (
          <p className="text-sm text-muted">As a {stageLabel} you do not add work history, so we will skip it. You can change your career stage to Working professional on your profile first if you are working.</p>
        ) : (
          <p className="text-sm text-muted">These companies are not on Cohort yet, so each job shows as <Badge tone="info">{OUTSIDE_ENTRY_LABEL}</Badge>. When a company joins, you can send the job to it for approval.</p>
        )}
        {canAddWork && jobs.map((j, i) => (
          <div key={i} className={`space-y-2 rounded-md border p-3 ${j.keep ? "border-brand-200" : "border-line opacity-70"}`}>
            <Checkbox label={<b>{j.title || "Untitled"}{j.companyName && ` at ${j.companyName}`}</b>} checked={j.keep} onChange={(e) => setJob(i, { keep: e.target.checked })} />
            {j.companyOnCohort && <p className="text-xs text-brand-700">{j.companyOnCohort.name} is on Cohort. After saving, you can send this job to them for approval from your profile.</p>}
            {j.keep && (
              <div className="grid gap-2 sm:grid-cols-2">
                <TextInput label="Company" value={j.companyName} onChange={(e) => setJob(i, { companyName: e.target.value })} />
                <TextInput label="Title" value={j.title} onChange={(e) => setJob(i, { title: e.target.value })} />
                <Select label="Type" value={j.employmentType} onChange={(e) => setJob(i, { employmentType: e.target.value })} options={typeOptions} />
                <TextInput label="Location" value={j.location ?? ""} onChange={(e) => setJob(i, { location: e.target.value })} />
                <TextInput label="Start month" type="month" value={month(j.startDate)} onChange={(e) => setJob(i, { startDate: e.target.value ? `${e.target.value}-01` : "" })} />
                {!j.isCurrent && <TextInput label="End month" type="month" value={month(j.endDate)} onChange={(e) => setJob(i, { endDate: e.target.value ? `${e.target.value}-01` : null })} />}
                <Checkbox label="I currently work here" checked={j.isCurrent} onChange={(e) => setJob(i, { isCurrent: e.target.checked })} />
              </div>
            )}
          </div>
        ))}
        {canAddWork && !jobs.length && <p className="text-sm text-muted">We did not find any jobs. You can add them on your profile.</p>}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-brand-800">Education</h2>
        {edu.map((e, i) => (
          <div key={i} className={`space-y-2 rounded-md border p-3 ${e.keep ? "border-brand-200" : "border-line opacity-70"}`}>
            <Checkbox label={<b>{e.degree}{e.institution && `, ${e.institution}`}</b>} checked={e.keep} onChange={(x) => setE(i, { keep: x.target.checked })} />
            {e.keep && (
              <div className="grid gap-2 sm:grid-cols-2">
                <TextInput label="Institution" value={e.institution} onChange={(x) => setE(i, { institution: x.target.value })} />
                <TextInput label="Degree" value={e.degree} onChange={(x) => setE(i, { degree: x.target.value })} />
                <TextInput label="Field of study" value={e.field} onChange={(x) => setE(i, { field: x.target.value })} />
                <div className="grid grid-cols-2 gap-2">
                  <TextInput label="Start year" inputMode="numeric" value={e.startYear} onChange={(x) => setE(i, { startYear: x.target.value.replace(/\D/g, "").slice(0, 4) })} />
                  <TextInput label="End year" inputMode="numeric" value={e.endYear} onChange={(x) => setE(i, { endYear: x.target.value.replace(/\D/g, "").slice(0, 4) })} />
                </div>
              </div>
            )}
          </div>
        ))}
        {!edu.length && <p className="text-sm text-muted">We did not find any education.</p>}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-brand-800">Skills</h2>
        {draft.skills.length ? (
          <div className="flex flex-wrap gap-2">
            {draft.skills.map((s) => {
              const on = skillIds.includes(s.id);
              return (
                <button key={s.id} type="button" aria-pressed={on} onClick={() => setSkillIds(on ? skillIds.filter((x) => x !== s.id) : [...skillIds, s.id])}
                  className={`rounded-full px-3 py-1 text-sm ring-1 ${on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-muted ring-line"}`}>{on ? "✓ " : ""}{s.name}</button>
              );
            })}
          </div>
        ) : <p className="text-sm text-muted">We did not find skills from our list.</p>}
        {draft.unmatchedSkills.length > 0 && <p className="text-xs text-muted">Not in our skills list, so not added: {draft.unmatchedSkills.join(", ")}.</p>}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-brand-800">Certifications</h2>
        {certs.map((c, i) => (
          <div key={i} className={`space-y-2 rounded-md border p-3 ${c.keep ? "border-brand-200" : "border-line opacity-70"}`}>
            <Checkbox label={<b>{c.name}</b>} checked={c.keep} onChange={(x) => setC(i, { keep: x.target.checked })} />
            {c.keep && (
              <div className="grid gap-2 sm:grid-cols-3">
                <TextInput label="Name" value={c.name} onChange={(x) => setC(i, { name: x.target.value, catalogId: null })} />
                <TextInput label="Issued by" value={c.issuer} onChange={(x) => setC(i, { issuer: x.target.value })} />
                <TextInput label="Issued on" type="date" value={c.issuedOn} onChange={(x) => setC(i, { issuedOn: x.target.value })} />
              </div>
            )}
            {!c.keep && (!c.issuedOn || !c.issuer) && <p className="text-xs text-muted">Tick it and add {[!c.issuer && "who issued it", !c.issuedOn && "the date"].filter(Boolean).join(" and ")} to keep it.</p>}
          </div>
        ))}
        {!certs.length && <p className="text-sm text-muted">We did not find any certifications.</p>}
        {certs.length > 0 && <p className="text-xs text-muted">Certifications you import are added to your profile without a post on the feed.</p>}
      </section>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button busy={busy} onClick={save}>Add to my profile</Button>
        <Button variant="ghost" onClick={onCancel}>Skip for now</Button>
      </div>
    </div>
  );
}
