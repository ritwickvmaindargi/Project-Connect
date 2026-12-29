"use client";
import { OUTSIDE_ENTRY_LABEL } from "@connect/shared";
import { industryLabel } from "@/lib/taxonomy";
import Link from "next/link";
import { companyPath } from "@/lib/links";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/hooks";
import { fmtDate } from "@/lib/api";
import { Alert, Avatar, Badge, Button, ButtonLink, Card, Loading, VerifiedBadge } from "@/components/ui";
import { EntryStatus, label } from "@/components/status";
import { BlockButton, FollowButton, ReportButton } from "@/components/ReportButton";
import { ShareProfile } from "@/components/share";
import { ProfileViewsLink, ProfileVisit } from "@/components/profile-views";
import { PostList } from "@/components/posts";
import { useState } from "react";
import { AskRecommendation, RecommendationItem, WriteRecommendation } from "@/components/recommendations";

/**
 * A person's profile as others see it. Used on /people/[id] and as the
 * default view of /me (17 Dec: view first, edit behind a button). On your
 * own profile, Follow/Block/Report are replaced by "Edit profile".
 */
export function ProfileView({ id }: { id: string }) {
  const { me } = useSession();
  const { data: p, error, reload } = useApi<any>(`/users/${id}`);
  const [panel, setPanel] = useState<"" | "followers" | "following" | "recommendations">("");
  const [form, setForm] = useState<"" | "write" | "ask">("");
  const [sent, setSent] = useState("");
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!p) return <Loading />;
  const cj = p.currentJob;
  const self = me?.account.id === p.id;
  return (
    <div className="space-y-6">
      {!self && <ProfileVisit id={p.id} />}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-4">
          <Avatar src={p.avatarUrl} name={p.name} size={88} />
          <div>
            <h1 className="text-2xl font-semibold text-brand-800">{p.name} {p.isFresher && <Badge tone="info">Fresher</Badge>}{p.isStudent && <Badge tone="info">Student</Badge>}</h1>
            <p className="text-muted">{p.headline}</p>
            <p className="mt-1 text-sm text-muted">{[p.primaryRole?.name, p.location?.name, industryLabel(p.industry)].filter(Boolean).join(" · ")}</p>
            <p className="mt-1 text-sm text-muted">Verified work history: {p.verifiedWorkHistory.verified} of {p.verifiedWorkHistory.total}</p>
            <CountTabs p={p} value={panel} onChange={(v) => setPanel(panel === v ? "" : v)} />
            {self && <ProfileViewsLink />}
          </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {self ? <><ButtonLink href="/recommendations" variant="secondary">Recommendations</ButtonLink><ButtonLink href="/me?edit=1">Edit profile</ButtonLink></> : <>
              <FollowButton targetType="user" targetId={p.id} following={p.viewerFollows} onChange={reload} />
              {p.viewerCanMessage && <ButtonLink href={`/messages/${p.id}`} variant="secondary">Message</ButtonLink>}
              <BlockButton targetType="user" targetId={p.id} />
            </>}
          </div>
        </div>
        {!self && me && p.viewerRecommendation?.workedTogether && (
          <RecommendActions p={p} form={form} setForm={setForm} sent={sent} onDone={(msg) => { setForm(""); setSent(msg); reload(); }} />
        )}
        {cj && (
          <div className="mt-4 rounded-md bg-canvas p-4">
            <div className="text-xs uppercase tracking-wide text-muted">Current job</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="font-medium">{cj.title}</span> at <Link href={companyPath(cj.company)} className="underline">{cj.company.name}</Link>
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
      {self && <ShareProfile p={p} />}
      {panel && <PeoplePanel p={p} panel={panel} self={self} onClose={() => setPanel("")} />}
      {p.highlightedRecommendations.length > 0 && (
        <Card title="Recommendations" actions={p.recommendations > p.highlightedRecommendations.length
          ? <button className="text-sm text-brand-700 underline" onClick={() => setPanel("recommendations")}>See all {p.recommendations}</button> : undefined}>
          <div className="divide-y divide-line">
            {p.highlightedRecommendations.map((r: any) => <RecommendationItem key={r.id} rec={r} compact />)}
          </div>
        </Card>
      )}
      {!p.isFresher && !p.isStudent && (
        <Card title="Experience">
          <ul className="divide-y divide-line">
            {p.experience.map((e: any) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium">{e.title}</div>
                  <div className="text-sm text-muted"><Link href={companyPath(e.company)} className="underline">{e.company.name}</Link> · {label("employmentType", e.employmentType)} · {fmtDate(e.startDate)} – {e.isCurrent ? "Present" : fmtDate(e.endDate)}</div>
                </div>
                <EntryStatus status={e.status} exitStatus={e.exitStatus} />
              </li>
            ))}
            {(p.outsideExperience ?? []).map((o: any) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium">{o.title}</div>
                  <div className="text-sm text-muted">{o.companyName} · {label("employmentType", o.employmentType)} · {fmtDate(o.startDate)} – {o.isCurrent ? "Present" : fmtDate(o.endDate)}</div>
                </div>
                <span title="This company is not on Cohort yet, so it has not verified this job."><Badge tone="info">{OUTSIDE_ENTRY_LABEL}</Badge></span>
              </li>
            ))}
            {!p.experience.length && !(p.outsideExperience ?? []).length && <li className="py-2 text-sm text-muted">No entries.</li>}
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

/** Followers, following and recommendations counts, as tabs that open the list below the profile header. */
function CountTabs({ p, value, onChange }: { p: any; value: string; onChange: (v: "followers" | "following" | "recommendations") => void }) {
  const tabs = [
    { id: "followers" as const, n: p.followers, label: p.followers === 1 ? "follower" : "followers" },
    { id: "following" as const, n: p.following, label: "following" },
    { id: "recommendations" as const, n: p.recommendations, label: p.recommendations === 1 ? "recommendation" : "recommendations" },
  ];
  return (
    <div role="tablist" aria-label="Connections" className="mt-2 flex flex-wrap gap-1">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset transition-colors ${value === t.id ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink ring-line hover:bg-brand-50"}`}>
          <b>{t.n}</b> {t.label}
        </button>
      ))}
    </div>
  );
}

function PeoplePanel({ p, panel, self, onClose }: { p: any; panel: "followers" | "following" | "recommendations"; self: boolean; onClose: () => void }) {
  const path = panel === "followers" ? `/follows/user/${p.id}/followers` : panel === "following" ? `/users/${p.id}/following` : `/users/${p.id}/recommendations`;
  const { data } = useApi<any[]>(path);
  const title = panel === "followers" ? "Followers" : panel === "following" ? "Following" : "Recommendations";
  return (
    <Card title={title} actions={<div className="flex items-center gap-3">
      {self && panel === "recommendations" && <Link href="/recommendations" className="text-sm text-brand-700 underline">Manage recommendations</Link>}
      <button className="text-sm text-muted hover:text-ink" onClick={onClose}>Close</button></div>}>
      {!data ? <Loading /> : !data.length ? <p className="text-sm text-muted">{panel === "recommendations" ? (self ? "No recommendations yet. Ask a colleague from your work history for one." : "No recommendations yet.") : "Nobody yet."}</p>
        : panel === "recommendations"
          ? <div className="divide-y divide-line">{data.map((r) => <RecommendationItem key={r.id} rec={r} />)}</div>
          : <ul className="divide-y divide-line">{data.map((x) => (
            <li key={x.id} className="py-2 text-sm">
              <Link href={x.type === "company" ? `/companies/${x.id}` : `/people/${x.id}`} className="font-medium underline">{x.name}</Link>
              {x.headline && <span className="text-muted"> · {x.headline}</span>}{x.type === "company" && <span className="text-muted"> · Company</span>}
            </li>))}</ul>}
    </Card>
  );
}

/** On a colleague's profile: write them a recommendation or ask them for one. */
function RecommendActions({ p, form, setForm, sent, onDone }: { p: any; form: string; setForm: (f: "" | "write" | "ask") => void; sent: string; onDone: (msg: string) => void }) {
  const v = p.viewerRecommendation;
  const first = p.name.split(" ")[0];
  return (
    <div className="mt-4 space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">You worked together at {v.sharedCompanies.map((c: any) => c.name).join(", ")}.</span>
        {v.theirRequestId && !v.given && <Badge tone="warn">{first} asked you for a recommendation</Badge>}
        {!v.given && form !== "write" && <Button size="sm" variant="secondary" onClick={() => setForm("write")}>Recommend {first}</Button>}
        {v.given && <Badge tone="good">✓ You recommended {first}</Badge>}
        {!v.received && !v.asked && form !== "ask" && <Button size="sm" variant="secondary" onClick={() => setForm("ask")}>Ask for a recommendation</Button>}
        {v.asked && <Badge>Recommendation requested</Badge>}
      </div>
      {sent && <Alert tone="good">{sent}</Alert>}
      {form === "write" && <WriteRecommendation recipientId={p.id} name={p.name} companies={v.sharedCompanies} requestId={v.theirRequestId}
        onDone={() => onDone(`Recommendation sent. ${first} can now highlight it on their profile.`)} onCancel={() => setForm("")} />}
      {form === "ask" && <AskRecommendation userId={p.id} name={p.name} companies={v.sharedCompanies}
        onDone={() => onDone(`Request sent to ${first}.`)} onCancel={() => setForm("")} />}
    </div>
  );
}
