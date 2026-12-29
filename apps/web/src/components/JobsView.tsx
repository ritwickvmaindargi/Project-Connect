"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EMPLOYMENT_TYPES, WORK_MODES } from "@connect/shared";
import { api, qs } from "@/lib/api";
import { locationOptions, roleOptions, useTaxonomy } from "@/lib/taxonomy";
import { Button, Card, Empty, Loading, PageHeader, Select, TextInput } from "@/components/ui";
import { label } from "@/components/status";
import { JobCard } from "@/components/JobCard";
import { useSeed } from "@/components/Seed";
import { JobAlertsCard } from "@/components/JobAlerts";
import { AddSkillsPrompt } from "@/components/SkillFit";
import { isStaff, useSession } from "@/lib/session";
import { ButtonLink } from "@/components/ui";

/** Rendered without a Suspense boundary, so the list is part of the first HTML that search engines read. */
export function JobsView() {
  const sp = useSearchParams();
  const router = useRouter();
  const tax = useTaxonomy();
  const { me } = useSession();
  const init = Object.fromEntries(sp.entries());
  const [f, setF] = useState<Record<string, string>>({ sort: "newest", ...init });
  // Until someone searches, show every open job, newest first (Ritwick, 20 Dec).
  const ready = !!(init.locationId && init.roleId);
  const path = `/jobs?${ready ? sp.toString() : qs({ page: init.page })}`;
  const seed = useSeed<any>(path);
  const [res, setRes] = useState<any>(seed);
  useEffect(() => {
    setRes(seed);
    // Anything the server already sent stays on screen if this read fails.
    api(path).then(setRes, () => {});
  }, [path, seed]);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const search = () => router.push(`/jobs?${qs({ ...f, page: undefined })}`);
  // Real links, so search engines can follow them to every open job.
  const pageHref = (page: number) => { const rest = qs({ ...(ready ? init : {}), page: page > 1 ? page : undefined }); return rest ? `/jobs?${rest}` : "/jobs"; };
  return (
    <div className="space-y-6">
      <PageHeader title="Jobs" subtitle="Every company job shows its salary range and visa terms. Jobs marked Listed by Cohort are applied for on the employer's site." actions={me && !isStaff(me) && <div className="flex flex-wrap gap-2"><ButtonLink href="/applications" variant="secondary">My applications</ButtonLink><ButtonLink href="/referrals" variant="secondary">Referrals</ButtonLink><ButtonLink href="/invites" variant="secondary">Interview invites</ButtonLink><ButtonLink href="/jobs/saved" variant="secondary">★ Saved jobs</ButtonLink></div>} />
      <Card>
        {!tax ? <Loading /> : <form className="grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); search(); }}>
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
        </form>}
      </Card>
      {me && !isStaff(me) && <JobAlertsCard />}
      {!res ? <Loading /> : (
        <div className="space-y-3">
          <p className="text-sm text-muted">{ready ? `${res.total} open job${res.total === 1 ? "" : "s"} match` : `All open jobs (${res.total}), newest first. Choose a location and a role to search.`}</p>
          {!ready && <p className="text-sm"><Link href="/jobs/explore" className="text-brand-700 underline">Browse jobs by role and city</Link></p>}
          <AddSkillsPrompt />
          {res.items.map((j: any) => <JobCard key={j.id} j={j} />)}
          {!res.items.length && <Empty>No open jobs match. Try fewer filters.</Empty>}
          <div className="flex gap-2">
            {res.page > 1 && <ButtonLink variant="secondary" href={pageHref(res.page - 1)}>Previous</ButtonLink>}
            {res.page * res.pageSize < res.total && <ButtonLink variant="secondary" href={pageHref(res.page + 1)}>Next</ButtonLink>}
          </div>
        </div>
      )}
    </div>
  );
}
