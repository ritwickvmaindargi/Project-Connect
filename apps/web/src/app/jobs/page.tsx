"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EMPLOYMENT_TYPES, WORK_MODES } from "@connect/shared";
import { api, fmtDate, qs, salaryText } from "@/lib/api";
import { locationOptions, roleOptions, useTaxonomy } from "@/lib/taxonomy";
import { Badge, Button, Card, Empty, ListedByBadge, Loading, PageHeader, Select, TextInput, VerifiedBadge } from "@/components/ui";
import { label } from "@/components/status";
import { ReplyBadge } from "@/components/reply-score";
import { JobAlertsCard } from "@/components/JobAlerts";
import { SaveJobButton } from "@/components/SaveJobButton";
import { AddSkillsPrompt, SkillFitBadge } from "@/components/SkillFit";
import { isStaff, useSession } from "@/lib/session";
import { ButtonLink } from "@/components/ui";

function JobsInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const tax = useTaxonomy();
  const { me } = useSession();
  const init = Object.fromEntries(sp.entries());
  const [f, setF] = useState<Record<string, string>>({ sort: "newest", ...init });
  const [res, setRes] = useState<any>(null);
  // Until someone searches, show every open job, newest first (Ritwick, 20 Dec).
  const ready = !!(init.locationId && init.roleId);
  useEffect(() => {
    setRes(null);
    api(`/jobs?${ready ? sp.toString() : qs({ page: init.page })}`).then(setRes);
  }, [sp, ready]);
  if (!tax) return <Loading />;
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const search = (page = 1) => router.push(`/jobs?${qs({ ...(ready || page === 1 ? f : {}), page: page > 1 ? page : undefined })}`);
  return (
    <div className="space-y-6">
      <PageHeader title="Jobs" subtitle="Every company job shows its salary range and visa terms. Jobs marked Listed by Cohort are applied for on the employer's site." actions={me && !isStaff(me) && <div className="flex flex-wrap gap-2"><ButtonLink href="/applications" variant="secondary">My applications</ButtonLink><ButtonLink href="/referrals" variant="secondary">Referrals</ButtonLink><ButtonLink href="/invites" variant="secondary">Interview invites</ButtonLink><ButtonLink href="/jobs/saved" variant="secondary">★ Saved jobs</ButtonLink></div>} />
      <Card>
        <form className="grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <Select label="Location *" value={f.locationId ?? ""} onChange={set("locationId")} placeholder="Choose…" options={locationOptions(tax.locations).map((l) => ({ value: l.id, label: l.name }))} />
          <Select label="Role *" value={f.roleId ?? ""} onChange={set("roleId")} placeholder="Choose…" options={roleOptions(tax.roles).map((r) => ({ value: r.id, label: r.name }))} />
          <Select label="Work mode" value={f.workMode ?? ""} onChange={set("workMode")} placeholder="Any" options={WORK_MODES.map((m) => ({ value: m, label: label("workMode", m) }))} />
          <Select label="Employment type" value={f.employmentType ?? ""} onChange={set("employmentType")} placeholder="Any" options={EMPLOYMENT_TYPES.map((m) => ({ value: m, label: label("employmentType", m) }))} />
          <TextInput label="Your experience (years)" type="number" min={0} value={f.experience ?? ""} onChange={set("experience")} />
          <TextInput label="Minimum salary (per year, INR)" type="number" value={f.minSalary ?? ""} onChange={set("minSalary")} />
          <Select label="Visa sponsorship" value={f.visaSponsorship ?? ""} onChange={set("visaSponsorship")} placeholder="Any" options={[{ value: "true", label: "Offered" }, { value: "false", label: "Not offered" }]} />
          <Select label="Hires foreign nationals" value={f.hiringForeigners ?? ""} onChange={set("hiringForeigners")} placeholder="Any" options={[{ value: "true", label: "Yes" }, { value: "false", label: "No" }]} />
          <Select label="Posted" value={f.postedWithinDays ?? ""} onChange={set("postedWithinDays")} placeholder="Any time" options={[{ value: "1", label: "Last 24 hours" }, { value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }]} />
          <TextInput label="Keywords" value={f.q ?? ""} onChange={set("q")} placeholder="Title, company…" />
          <Select label="Sort" value={f.sort ?? "newest"} onChange={set("sort")} options={[{ value: "newest", label: "Newest" }, { value: "salary", label: "Highest salary" }]} />
          <div className="flex items-end"><Button type="submit" disabled={!f.locationId || !f.roleId}>Search</Button></div>
        </form>
      </Card>
      {me && !isStaff(me) && <JobAlertsCard />}
      {!res ? <Loading /> : (
        <div className="space-y-3">
          <p className="text-sm text-muted">{ready ? `${res.total} open job${res.total === 1 ? "" : "s"} match` : `All open jobs (${res.total}), newest first. Choose a location and a role to search.`}</p>
          <AddSkillsPrompt />
          {res.items.map((j: any) => (
            <Card key={j.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/jobs/${j.id}`} className="text-lg font-semibold text-brand-700 hover:underline">{j.title}</Link>
                  {j.listedByPlatform ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">{j.employerName}</span> <Link href={`/companies/${j.company.id}`}><ListedByBadge name={j.company.name} /></Link></div>
                  ) : <div className="flex items-center gap-2 text-sm"><Link href={`/companies/${j.company.id}`} className="underline">{j.company.name}</Link> <VerifiedBadge verified={j.company.verified} />{j.hiringType === "on_behalf_of_client" && <Badge>{j.clientName ? `Agency, for ${j.clientName}` : "Agency, for a client"}</Badge>}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <div className="rounded-md bg-accent-50 px-2 py-1 text-right text-sm font-semibold text-accent-700">{j.salary.min == null && j.listedByPlatform ? "Salary not disclosed" : salaryText(j.salary)}</div>
                  {me && <SaveJobButton size="sm" jobId={j.id} saved={j.viewerSaved} />}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <Badge>{j.locations.map((l: any) => l.name).join(", ")}</Badge><Badge>{label("workMode", j.workMode)}</Badge><Badge>{j.experience.min}–{j.experience.max} yrs</Badge>
                {j.visaSponsorship != null && <Badge tone={j.visaSponsorship ? "good" : "neutral"}>Visa sponsorship: {j.visaSponsorship ? "Yes" : "No"}</Badge>}
                {j.hiringForeigners != null && <Badge tone={j.hiringForeigners ? "good" : "neutral"}>Foreign nationals: {j.hiringForeigners ? "Yes" : "No"}</Badge>}
                <SkillFitBadge fit={j.viewerFit} />
                {j.requiredCertifications.length > 0 && <Badge tone="warn">Must have: {j.requiredCertifications.map((c: any) => c.name).join(", ")}</Badge>}
                <ReplyBadge score={j.companyReplyScore} />
                <span className="text-muted">Posted {fmtDate(j.publishedAt)}</span>
              </div>
            </Card>
          ))}
          {!res.items.length && <Empty>No open jobs match. Try fewer filters.</Empty>}
          <div className="flex gap-2">
            {res.page > 1 && <Button variant="secondary" onClick={() => search(res.page - 1)}>Previous</Button>}
            {res.page * res.pageSize < res.total && <Button variant="secondary" onClick={() => search(res.page + 1)}>Next</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
export default function Page() { return <Suspense><JobsInner /></Suspense>; }
