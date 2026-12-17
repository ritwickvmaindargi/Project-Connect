"use client";
import { industryLabel } from "@/lib/taxonomy";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/hooks";
import { salaryText } from "@/lib/api";
import { Alert, Badge, ButtonLink, Card, Loading, PageHeader, VerifiedBadge } from "@/components/ui";
import { label } from "@/components/status";
import { BlockButton, FollowButton, ReportButton } from "@/components/ReportButton";
import { PostList } from "@/components/posts";

const yn = (v: boolean | null) => (v == null ? "Not stated" : v ? "Yes" : "No");

export default function Company() {
  const { id } = useParams<{ id: string }>();
  const { data: c, error, reload } = useApi<any>(`/companies/${id}`);
  const jobs = useApi<any[]>(`/companies/${id}/jobs`);
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!c) return <Loading />;
  const p = c.policies ?? {};
  return (
    <div className="space-y-6">
      <PageHeader
        title={<span className="flex items-center gap-2">{c.name} <VerifiedBadge verified={c.verified} />{c.type === "agency" && <Badge>Staffing agency</Badge>}</span>}
        subtitle={<>{industryLabel(c.industry)} · {c.sizeBand} employees{c.hqLocation?.name && ` · ${c.hqLocation.name}`} · <a href={c.website} className="underline" rel="noopener nofollow">{c.domain}</a> · {c.followers} followers · {c.verifiedEmployees} verified employees</>}
        actions={<>
          <FollowButton targetType="company" targetId={c.id} following={c.viewerFollows} onChange={reload} />
          {["owner", "admin", "content_editor"].includes(c.viewerRole) && <ButtonLink href={`/companies/${c.id}/blogs`} variant="secondary">Posts</ButtonLink>}
          {c.viewerRole && c.viewerRole !== "content_editor" && <ButtonLink href={`/companies/${c.id}/manage`} variant="secondary">Manage</ButtonLink>}
        </>}
      />
      {c.verificationStatus === "under_review" && <Alert>This agency is waiting for review by the platform team.</Alert>}
      {!c.verified && c.verificationStatus !== "under_review" && <Alert tone="warn">This company is not verified yet. It cannot approve employment or publish jobs until it is.</Alert>}
      {c.about && <Card><p className="whitespace-pre-line text-sm">{c.about}</p></Card>}
      <Card title="Policies">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-muted">Notice period</dt><dd>{p.noticePeriodDays != null ? `${p.noticePeriodDays} days` : "Not stated"}</dd></div>
          <div><dt className="text-muted">Notice buyout</dt><dd>{yn(p.buyoutAllowed)}</dd></div>
          <div><dt className="text-muted">Work mode</dt><dd>{p.workMode ? label("workMode", p.workMode) : "Not stated"}</dd></div>
          <div><dt className="text-muted">Probation</dt><dd>{p.probationMonths != null ? `${p.probationMonths} months` : "Not stated"}</dd></div>
          <div><dt className="text-muted">Relocation support</dt><dd>{yn(p.relocationSupport)}</dd></div>
          <div><dt className="text-muted">Visa sponsorship (default)</dt><dd>{yn(p.defaultVisaSponsorship)}</dd></div>
        </dl>
      </Card>
      <Card title={`Open jobs (${c.openJobs})`}>
        <ul className="divide-y divide-line">
          {(jobs.data ?? []).filter((j) => j.status === "open").map((j) => (
            <li key={j.id} className="py-3">
              <Link href={`/jobs/${j.id}`} className="font-medium hover:underline">{j.title}</Link>
              <div className="text-sm text-muted">{j.locations.map((l: any) => l.name).join(", ")} · {label("workMode", j.workMode)} · {salaryText(j.salary)}</div>
            </li>
          ))}
          {jobs.data && !jobs.data.some((j) => j.status === "open") && <li className="py-2 text-sm text-muted">No open jobs.</li>}
        </ul>
      </Card>
      <div>
        <h2 className="mb-3 text-base font-semibold">Posts</h2>
        <PostList path={`/companies/${c.id}/posts`} empty="No posts yet." />
      </div>
      <p className="text-sm text-muted">Work here? <Link href="/me?edit=1" className="underline">Add it to your experience</Link> and the company&apos;s admins will be asked to approve it.</p>
      <div className="flex gap-2"><ReportButton targetType="company" targetId={c.id} /><BlockButton targetType="company" targetId={c.id} /></div>
    </div>
  );
}
