"use client";
import { useState } from "react";
import { EMPLOYMENT_TYPES, LIMITS, PAY_PERIODS, publishProblems, WORK_MODES } from "@connect/shared";
import { industryLabel, locationOptions, useTaxonomy } from "@/lib/taxonomy";
import { Alert, Button, ErrorText, Loading, MultiPick, Select, TextArea, TextInput, YesNo } from "./ui";
import { label } from "./status";
import type { ApiError } from "@/lib/api";

export interface JobFormValue {
  title: string; roleId: number | ""; description: string; locationIds: number[]; workMode: string; employmentType: string;
  expMin: number; expMax: number; skillIds: number[]; openings: number; salaryMin: number | ""; salaryMax: number | ""; currency: string; payPeriod: string;
  visaSponsorship: boolean | null; hiringForeigners: boolean | null; relocationSupport: boolean | null; hiringType: string | null; clientName: string;
  requiredCertIds: number[];
}

export function jobFromApi(j: any): JobFormValue {
  return {
    title: j.title, roleId: j.role.id, description: j.description, locationIds: j.locations.map((l: any) => l.id), workMode: j.workMode, employmentType: j.employmentType,
    expMin: j.experience.min, expMax: j.experience.max, skillIds: j.skills.map((s: any) => s.id), openings: j.openings, salaryMin: j.salary.min ?? "", salaryMax: j.salary.max ?? "",
    currency: j.salary.currency, payPeriod: j.salary.period, visaSponsorship: j.visaSponsorship, hiringForeigners: j.hiringForeigners, relocationSupport: j.relocationSupport,
    hiringType: j.hiringType, clientName: j.clientName ?? "", requiredCertIds: (j.requiredCertifications ?? []).map((c: any) => c.id),
  };
}

export function jobBody(v: JobFormValue) {
  return { ...v, roleId: Number(v.roleId), salaryMin: v.salaryMin === "" ? null : Number(v.salaryMin), salaryMax: v.salaryMax === "" ? null : Number(v.salaryMax), clientName: v.clientName || null };
}

export function JobForm({ initial, policy, isAgency, onSubmit, submitLabel, busy, error }: {
  initial?: JobFormValue; policy?: any; isAgency: boolean; onSubmit: (v: JobFormValue) => void; submitLabel: string; busy: boolean; error: ApiError | null;
}) {
  const tax = useTaxonomy();
  const [v, setV] = useState<JobFormValue>(initial ?? {
    title: "", roleId: "", description: "", locationIds: [], workMode: policy?.workMode ?? "hybrid", employmentType: "full_time", expMin: 0, expMax: 3, skillIds: [], openings: 1,
    salaryMin: "", salaryMax: "", currency: "INR", payPeriod: "year", visaSponsorship: policy?.defaultVisaSponsorship ?? null, hiringForeigners: policy?.defaultHiringForeigners ?? null,
    relocationSupport: policy?.relocationSupport ?? null, hiringType: isAgency ? null : "direct", clientName: "", requiredCertIds: [],
  });
  if (!tax) return <Loading />;
  const fe = error?.fields ?? {};
  const set = (k: keyof JobFormValue, num = false) => (e: any) => setV({ ...v, [k]: num ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value });
  // Live check of the publish rules (JOB-02) so recruiters see problems before saving.
  const problems = publishProblems({ ...jobBody(v), hiringType: v.hiringType }, { isAgency });
  return (
    <div className="space-y-4">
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
        hint="Optional. People without these on their profile cannot apply. Changes apply to new applications only" />
      <TextArea label="Description" value={v.description} onChange={set("description")} error={fe.description} rows={8} />
      <fieldset className="rounded-md border border-line p-4">
        <legend className="px-1 text-sm font-semibold">Pay and visa (required to publish)</legend>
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
      {isAgency && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Hiring type" value={v.hiringType ?? ""} onChange={(e) => setV({ ...v, hiringType: e.target.value || null })} placeholder="Choose…" options={[{ value: "direct", label: "Direct" }, { value: "on_behalf_of_client", label: "On behalf of a client" }]} />
          {v.hiringType === "on_behalf_of_client" && <TextInput label="Client name (optional)" value={v.clientName} onChange={set("clientName")} />}
        </div>
      )}
      {problems.length > 0 && <Alert tone="warn">You can save a draft, but it cannot be published until: {problems.map((p) => p.message.toLowerCase()).join("; ")}.</Alert>}
      <ErrorText error={error} />
      <Button busy={busy} onClick={() => onSubmit(v)}>{submitLabel}</Button>
    </div>
  );
}
