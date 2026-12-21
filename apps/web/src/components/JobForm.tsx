"use client";
import { useEffect, useState } from "react";
import { EMPLOYMENT_TYPES, LIMITS, PAY_PERIODS, publishProblems, WORK_MODES } from "@connect/shared";
import { industryLabel, locationOptions, useTaxonomy } from "@/lib/taxonomy";
import { Alert, Button, ErrorText, Loading, MultiPick, Select, TextArea, TextInput, YesNo } from "./ui";
import { label } from "./status";
import { api, type ApiError } from "@/lib/api";

export interface JobFormValue {
  title: string; roleId: number | ""; description: string; locationIds: number[]; workMode: string; employmentType: string;
  expMin: number; expMax: number; skillIds: number[]; openings: number; salaryMin: number | ""; salaryMax: number | ""; currency: string; payPeriod: string;
  visaSponsorship: boolean | null; hiringForeigners: boolean | null; relocationSupport: boolean | null; hiringType: string | null; clientName: string;
  clientCompany: { id: string; name: string } | null; // A3: the client's company page, when it is on the platform
  requiredCertIds: number[];
  // Jobs listed by the platform: the employer named by text and the link to apply on their site.
  employerName?: string; applyUrl?: string;
}

export function jobFromApi(j: any): JobFormValue {
  return {
    title: j.title, roleId: j.role.id, description: j.description, locationIds: j.locations.map((l: any) => l.id), workMode: j.workMode, employmentType: j.employmentType,
    expMin: j.experience.min, expMax: j.experience.max, skillIds: j.skills.map((s: any) => s.id), openings: j.openings, salaryMin: j.salary.min ?? "", salaryMax: j.salary.max ?? "",
    currency: j.salary.currency, payPeriod: j.salary.period, visaSponsorship: j.visaSponsorship, hiringForeigners: j.hiringForeigners, relocationSupport: j.relocationSupport,
    hiringType: j.hiringType, clientName: j.clientName ?? "", clientCompany: j.clientCompany ? { id: j.clientCompany.id, name: j.clientCompany.name } : null, requiredCertIds: (j.requiredCertifications ?? []).map((c: any) => c.id),
    employerName: j.employerName ?? "", applyUrl: j.applyUrl ?? "",
  };
}

/** Body for the admin console's listed-job endpoints: no agency fields. */
export function listedJobBody(v: JobFormValue) {
  const { hiringType, clientName, clientCompanyId, ...rest } = jobBody(v) as any;
  return { ...rest, employerName: v.employerName ?? "", applyUrl: v.applyUrl ?? "" };
}

export function jobBody(v: JobFormValue) {
  const { clientCompany, ...rest } = v;
  return { ...rest, clientCompanyId: clientCompany?.id ?? null, roleId: Number(v.roleId), salaryMin: v.salaryMin === "" ? null : Number(v.salaryMin), salaryMax: v.salaryMax === "" ? null : Number(v.salaryMax), clientName: v.clientName || null };
}

/** A3: search companies on the platform so an agency can tag the client it is hiring for. */
function ClientCompanyPicker({ value, onChange, excludeId }: { value: { id: string; name: string } | null; onChange: (c: { id: string; name: string } | null) => void; excludeId?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; verified: boolean }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => {
      api<any>(`/search?type=companies&q=${encodeURIComponent(q.trim())}&pageSize=6`)
        .then((r) => setHits((r.items ?? []).filter((c: any) => c.id !== excludeId && c.type !== "agency")))
        .catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, excludeId]);
  if (value) {
    return (
      <div>
        <span className="block text-sm font-medium">Client company</span>
        <button type="button" onClick={() => onChange(null)} className="mt-1 rounded-full bg-brand-50 px-3 py-1 text-sm text-brand-700">{value.name} ×</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <label htmlFor="client-search" className="block text-sm font-medium">Tag the client company (optional)</label>
      <input id="client-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a company name…"
        className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />
      {hits.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full rounded-md border border-line bg-white shadow">
          {hits.map((c) => (
            <li key={c.id}><button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-canvas" onClick={() => { onChange({ id: c.id, name: c.name }); setQ(""); }}>{c.name}{c.verified ? " ✓" : ""}</button></li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-muted">The client&apos;s admins are told when the job goes live, and the job links to their page.</p>
    </div>
  );
}

export function JobForm({ initial, policy, isAgency, companyId, onSubmit, submitLabel, busy, error, listed = false }: {
  initial?: JobFormValue; policy?: any; isAgency: boolean; companyId?: string; onSubmit: (v: JobFormValue) => void; submitLabel: string; busy: boolean; error: ApiError | null;
  /** A job the platform lists for another employer (admin console): employer + apply link, pay and visa optional. */
  listed?: boolean;
}) {
  const tax = useTaxonomy();
  const [v, setV] = useState<JobFormValue>(initial ?? {
    title: "", roleId: "", description: "", locationIds: [], workMode: policy?.workMode ?? "hybrid", employmentType: "full_time", expMin: 0, expMax: 3, skillIds: [], openings: 1,
    salaryMin: "", salaryMax: "", currency: "INR", payPeriod: "year", visaSponsorship: policy?.defaultVisaSponsorship ?? null, hiringForeigners: policy?.defaultHiringForeigners ?? null,
    relocationSupport: policy?.relocationSupport ?? null, hiringType: isAgency ? null : "direct", clientName: "", clientCompany: null, requiredCertIds: [],
    employerName: "", applyUrl: "",
  });
  if (!tax) return <Loading />;
  const fe = error?.fields ?? {};
  const set = (k: keyof JobFormValue, num = false) => (e: any) => setV({ ...v, [k]: num ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value });
  // Live check of the publish rules (JOB-02) so recruiters see problems before saving.
  const problems = publishProblems({ ...jobBody(v), hiringType: v.hiringType }, { isAgency, payOptional: listed });
  if (listed && !v.employerName?.trim()) problems.push({ field: "employerName", message: "Name the employer" });
  if (listed && !v.applyUrl?.trim()) problems.push({ field: "applyUrl", message: "Add the link to apply on the employer's site" });
  return (
    <div className="space-y-4">
      {listed && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label="Employer" value={v.employerName ?? ""} onChange={set("employerName")} error={fe.employerName} placeholder="e.g. Infosys" hint="Shown on the job, next to the Listed by badge" />
          <TextInput label="Apply link (employer's site)" value={v.applyUrl ?? ""} onChange={set("applyUrl")} error={fe.applyUrl} placeholder="https://careers.example.com/jobs/123" hint="Signed-in members go here when they press Apply" />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput label="Job title" value={v.title} onChange={set("title")} error={fe.title} />
        <Select label="Role" value={v.roleId} onChange={set("roleId", true)} placeholder="Choose…" options={tax.roles.map((r) => ({ value: r.id, label: `${r.name} (${industryLabel(r.industry)})` }))} error={fe.roleId} />
        <Select label="Work mode" value={v.workMode} onChange={set("workMode")} options={WORK_MODES.map((m) => ({ value: m, label: label("workMode", m) }))} />
        <Select label="Employment type" value={v.employmentType} onChange={set("employmentType")} options={EMPLOYMENT_TYPES.map((m) => ({ value: m, label: label("employmentType", m) }))} />
        <TextInput label="Experience from (years)" type="number" min={0} value={v.expMin} onChange={set("expMin", true)} />
        <TextInput label="Experience to (years)" type="number" min={0} value={v.expMax} onChange={set("expMax", true)} error={fe.expMax} />
        <TextInput label="Openings" type="number" min={1} value={v.openings} onChange={set("openings", true)} />
      </div>
      <MultiPick label="Locations" items={locationOptions(tax.locations)} value={v.locationIds} onChange={(locationIds) => setV({ ...v, locationIds })} />
      <MultiPick label="Skills" items={tax.skills} value={v.skillIds} onChange={(skillIds) => setV({ ...v, skillIds })} max={30} />
      <MultiPick label="Must-have certifications" items={tax.certifications.map((c) => ({ id: c.id, name: `${c.name} · ${c.issuer}` }))} value={v.requiredCertIds}
        onChange={(requiredCertIds) => setV({ ...v, requiredCertIds })} max={LIMITS.requiredCertsMax}
        hint={listed ? "Optional. People without these on their profile do not get the apply link" : "Optional. People without these on their profile cannot apply. Changes apply to new applications only"} />
      <TextArea label="Description" value={v.description} onChange={set("description")} error={fe.description} rows={8} />
      <fieldset className="rounded-md border border-line p-4">
        <legend className="px-1 text-sm font-semibold">{listed ? "Pay and visa (optional)" : "Pay and visa (required to publish)"}</legend>
        <div className="grid gap-4 sm:grid-cols-4">
          <TextInput label="Minimum" type="number" value={v.salaryMin} onChange={set("salaryMin", true)} error={fe.salaryMin} />
          <TextInput label="Maximum" type="number" value={v.salaryMax} onChange={set("salaryMax", true)} error={fe.salaryMax} hint="At most 2× the minimum" />
          <TextInput label="Currency" value={v.currency} maxLength={3} onChange={(e) => setV({ ...v, currency: e.target.value.toUpperCase() })} />
          <Select label="Per" value={v.payPeriod} onChange={set("payPeriod")} options={PAY_PERIODS.map((p) => ({ value: p, label: p }))} />
          <YesNo label="Visa sponsorship" value={v.visaSponsorship} onChange={(x) => setV({ ...v, visaSponsorship: x })} />
          <YesNo label="Hiring foreign nationals" value={v.hiringForeigners} onChange={(x) => setV({ ...v, hiringForeigners: x })} />
          <YesNo label="Relocation support" value={v.relocationSupport} onChange={(x) => setV({ ...v, relocationSupport: x })} />
        </div>
      </fieldset>
      {isAgency && !listed && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Hiring type" value={v.hiringType ?? ""} onChange={(e) => setV({ ...v, hiringType: e.target.value || null })} placeholder="Choose…" options={[{ value: "direct", label: "Direct" }, { value: "on_behalf_of_client", label: "On behalf of a client" }]} />
          {v.hiringType === "on_behalf_of_client" && <ClientCompanyPicker value={v.clientCompany} excludeId={companyId} onChange={(clientCompany) => setV({ ...v, clientCompany })} />}
          {v.hiringType === "on_behalf_of_client" && !v.clientCompany && <TextInput label="Client name, if not on the platform (optional)" value={v.clientName} onChange={set("clientName")} />}
        </div>
      )}
      {problems.length > 0 && <Alert tone="warn">You can save a draft, but it cannot be published until: {problems.map((p) => p.message.toLowerCase()).join("; ")}.</Alert>}
      <ErrorText error={error} />
      <Button busy={busy} onClick={() => onSubmit(v)}>{submitLabel}</Button>
    </div>
  );
}
