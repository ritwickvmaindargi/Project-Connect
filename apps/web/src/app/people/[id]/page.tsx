"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/hooks";
import { fmtDate } from "@/lib/api";
import { Alert, Avatar, Badge, Card, Loading, VerifiedBadge } from "@/components/ui";
import { EntryStatus, label } from "@/components/status";
import { BlockButton, FollowButton, ReportButton } from "@/components/ReportButton";
import { PostList } from "@/components/posts";

export default function Person() {
  const { id } = useParams<{ id: string }>();
  const { data: p, error, reload } = useApi<any>(`/users/${id}`);
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!p) return <Loading />;
  const cj = p.currentJob;
  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-4">
          <Avatar src={p.avatarUrl} name={p.name} size={88} />
          <div>
            <h1 className="text-2xl font-semibold text-brand-800">{p.name} {p.isFresher && <Badge tone="info">Fresher</Badge>}</h1>
            <p className="text-muted">{p.headline}</p>
            <p className="mt-1 text-sm text-muted">{[p.primaryRole?.name, p.location?.name, p.industry === "it" ? "IT" : p.industry === "marketing" ? "Marketing" : null].filter(Boolean).join(" · ")}</p>
            <p className="mt-1 text-sm text-muted">{p.followers} followers · {p.following} following · Verified work history: {p.verifiedWorkHistory.verified} of {p.verifiedWorkHistory.total}</p>
          </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FollowButton targetType="user" targetId={p.id} following={p.viewerFollows} onChange={reload} />
            <BlockButton targetType="user" targetId={p.id} />
          </div>
        </div>
        {cj && (
          <div className="mt-4 rounded-md bg-canvas p-4">
            <div className="text-xs uppercase tracking-wide text-muted">Current job</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="font-medium">{cj.title}</span> at <Link href={`/companies/${cj.company.id}`} className="underline">{cj.company.name}</Link>
              <VerifiedBadge verified={cj.company.verified} /> <EntryStatus status={cj.status} />
            </div>
            <div className="mt-1 text-sm text-muted">Since {fmtDate(cj.startDate)}</div>
            {cj.policies && (
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                {cj.policies.noticePeriodDays != null && <span>Notice period: {cj.policies.noticePeriodDays} days{cj.policies.buyoutAllowed != null && ` (buyout ${cj.policies.buyoutAllowed ? "allowed" : "not allowed"})`}</span>}
                {cj.policies.workMode && <span>Work mode: {label("workMode", cj.policies.workMode)}</span>}
              </div>
            )}
          </div>
        )}
        {p.openToWork?.enabled && (
          <div className="mt-3"><Badge tone="good">Open to work</Badge> <span className="text-sm text-muted">{[...p.openToWork.roles, ...p.openToWork.locations].map((x: any) => x.name).join(", ")}</span></div>
        )}
        {p.contact && <p className="mt-3 text-sm text-muted">Contact (only you see this): {p.contact.email}{p.contact.phone && ` · ${p.contact.phone}`}</p>}
        {p.summary && <p className="mt-4 whitespace-pre-line text-sm">{p.summary}</p>}
        {p.skills.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{p.skills.map((s: any) => <Badge key={s.id}>{s.name}</Badge>)}</div>}
      </Card>
      {!p.isFresher && (
        <Card title="Experience">
          <ul className="divide-y divide-line">
            {p.experience.map((e: any) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium">{e.title}</div>
                  <div className="text-sm text-muted"><Link href={`/companies/${e.company.id}`} className="underline">{e.company.name}</Link> · {label("employmentType", e.employmentType)} · {fmtDate(e.startDate)} – {e.isCurrent ? "Present" : fmtDate(e.endDate)}</div>
                </div>
                <EntryStatus status={e.status} exitStatus={e.exitStatus} />
              </li>
            ))}
            {!p.experience.length && <li className="py-2 text-sm text-muted">No entries.</li>}
          </ul>
        </Card>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Education">
          {p.education.map((x: any) => <p key={x.id} className="text-sm"><b>{x.degree}</b>{x.field && `, ${x.field}`} · {x.institution} · {x.startYear}–{x.endYear ?? "present"} <span className="text-xs text-muted">Self-declared</span></p>)}
          {!p.education.length && <p className="text-sm text-muted">None listed.</p>}
        </Card>
        <Card title="Certifications">
          {p.certifications.map((x: any) => <p key={x.id} className="text-sm"><b>{x.name}</b> · {x.issuer} · {fmtDate(x.issuedOn)}{x.expired && <span className="text-muted"> · expired</span>} {x.credentialRef && (x.credentialRef.startsWith("http") ? <a href={x.credentialRef} className="underline" rel="noopener nofollow">credential</a> : `(${x.credentialRef})`)} <span className="text-xs text-muted">Self-declared</span></p>)}
          {!p.certifications.length && <p className="text-sm text-muted">None listed.</p>}
        </Card>
      </div>
      <div>
        <h2 className="mb-3 text-base font-semibold">Posts</h2>
        <PostList path={`/users/${p.id}/posts`} empty="No posts yet." />
      </div>
      <ReportButton targetType="user" targetId={p.id} />
    </div>
  );
}
