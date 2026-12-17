"use client";
import { industryLabel } from "@/lib/taxonomy";
import Link from "next/link";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/hooks";
import { fmtDate } from "@/lib/api";
import { Alert, Avatar, Badge, ButtonLink, Card, Loading, VerifiedBadge } from "@/components/ui";
import { EntryStatus, label } from "@/components/status";
import { BlockButton, FollowButton, ReportButton } from "@/components/ReportButton";
import { PostList } from "@/components/posts";

/**
 * A person's profile as others see it. Used on /people/[id] and as the
 * default view of /me (17 Dec: view first, edit behind a button). On your
 * own profile, Follow/Block/Report are replaced by "Edit profile".
 */
export function ProfileView({ id }: { id: string }) {
  const { me } = useSession();
  const { data: p, error, reload } = useApi<any>(`/users/${id}`);
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!p) return <Loading />;
  const cj = p.currentJob;
  const self = me?.account.id === p.id;
  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-4">
          <Avatar src={p.avatarUrl} name={p.name} size={88} />
          <div>
            <h1 className="text-2xl font-semibold text-brand-800">{p.name} {p.isFresher && <Badge tone="info">Fresher</Badge>}{p.isStudent && <Badge tone="info">Student</Badge>}</h1>
            <p className="text-muted">{p.headline}</p>
            <p className="mt-1 text-sm text-muted">{[p.primaryRole?.name, p.location?.name, industryLabel(p.industry)].filter(Boolean).join(" · ")}</p>
            <p className="mt-1 text-sm text-muted">{p.followers} followers · {p.following} following · Verified work history: {p.verifiedWorkHistory.verified} of {p.verifiedWorkHistory.total}</p>
          </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {self ? <ButtonLink href="/me?edit=1">Edit profile</ButtonLink> : <>
              <FollowButton targetType="user" targetId={p.id} following={p.viewerFollows} onChange={reload} />
              {p.viewerCanMessage && <ButtonLink href={`/messages/${p.id}`} variant="secondary">Message</ButtonLink>}
              <BlockButton targetType="user" targetId={p.id} />
            </>}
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
      {!p.isFresher && !p.isStudent && (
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
          {p.certifications.map((x: any) => <p key={x.id} className="text-sm"><b>{x.name}</b> · {x.issuer} · {fmtDate(x.issuedOn)}{x.expired && <span className="text-muted"> · expired</span>} {x.course ? <> <Link href={`/certificates/${x.course.verifyCode}`} className="underline">certificate</Link> <Badge tone="good">✓ Verified course · {x.course.band}</Badge></> : <>{x.credentialRef && (x.credentialRef.startsWith("http") ? <a href={x.credentialRef} className="underline" rel="noopener nofollow">credential</a> : `(${x.credentialRef})`)} <span className="text-xs text-muted">Self-declared</span></>}</p>)}
          {!p.certifications.length && <p className="text-sm text-muted">None listed.</p>}
        </Card>
      </div>
      <div>
        <h2 className="mb-3 text-base font-semibold">Posts</h2>
        <PostList path={`/users/${p.id}/posts`} empty="No posts yet." />
      </div>
      {!self && <ReportButton targetType="user" targetId={p.id} />}
    </div>
  );
}
