"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EMPLOYMENT_TYPES, SIZE_BANDS } from "@connect/shared";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { industryOptions, locationOptions, useTaxonomy } from "@/lib/taxonomy";
import { Alert, Button, Card, ErrorText, PageHeader, Select, TextArea, TextInput } from "@/components/ui";
import { label } from "@/components/status";

export default function NewCompany() {
  const router = useRouter();
  const { refresh } = useSession();
  const tax = useTaxonomy();
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ name: "", type: "company", industry: "it", sizeBand: "11-50", website: "https://", domain: "", hqLocationId: "", about: "", yourTitle: "", yourEmploymentType: "full_time", yourStartDate: "" });
  const fe = error?.fields ?? {};
  const existing = error?.details?.existingCompanyId;
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Create a company profile" subtitle="You become its Owner. To verify it, you will confirm a code sent to your work email on the company's domain." />
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label="Company name" value={f.name} onChange={set("name")} error={fe.name} />
          <Select label="Type" value={f.type} onChange={set("type")} options={[{ value: "company", label: "Company" }, { value: "agency", label: "Staffing agency" }]} />
          <Select label="Industry" value={f.industry} onChange={set("industry")} options={industryOptions} />
          <Select label="Size" value={f.sizeBand} onChange={set("sizeBand")} options={SIZE_BANDS.map((s) => ({ value: s, label: `${s} employees` }))} />
          <TextInput label="Website" value={f.website} onChange={set("website")} error={fe.website} />
          <TextInput label="Email domain" value={f.domain} onChange={set("domain")} error={fe.domain} placeholder="example.com" hint="Your company's own domain, not Gmail or similar. The website must be on it too. One profile per domain." />
          <Select label="Headquarters" value={f.hqLocationId} onChange={set("hqLocationId")} placeholder="Choose…" options={locationOptions(tax?.locations ?? []).map((l) => ({ value: l.id, label: l.name }))} />
        </div>
        <div className="mt-4"><TextArea label="About" value={f.about} onChange={set("about")} /></div>
        <h2 className="mt-6 mb-2 font-semibold">Your role there</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput label="Your title" value={f.yourTitle} onChange={set("yourTitle")} error={fe.yourTitle} />
          <Select label="Type" value={f.yourEmploymentType} onChange={set("yourEmploymentType")} options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: label("employmentType", t) }))} />
          <TextInput label="Start date" type="date" value={f.yourStartDate} onChange={set("yourStartDate")} error={fe.yourStartDate} />
        </div>
        <div className="mt-4 space-y-3">
          {existing ? <Alert tone="warn">{error!.message} <Link className="underline" href={`/companies/${existing}`}>Open the company</Link></Alert> : <ErrorText error={error} />}
          <Button busy={busy} onClick={() => run(async () => {
            const r = await api<{ id: string }>("/companies", { body: { ...f, hqLocationId: f.hqLocationId ? Number(f.hqLocationId) : null, about: f.about || null } });
            await refresh();
            router.push(`/companies/${r.id}/manage?tab=verification`);
          })}>Create company</Button>
        </div>
      </Card>
    </div>
  );
}
