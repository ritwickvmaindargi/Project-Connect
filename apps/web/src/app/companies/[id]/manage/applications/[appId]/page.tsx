"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Alert, Badge, Button, Card, ErrorText, Loading, PageHeader } from "@/components/ui";
import { ReferredTag } from "@/components/referrals";
import { AppStatus, EntryStatus, label } from "@/components/status";
import { RejectForm } from "@/components/rejection";

const NEXT: Record<string, string[]> = {
  applied: ["shortlisted", "interview", "hired", "rejected"], viewed: ["shortlisted", "interview", "hired", "rejected"],
  shortlisted: ["interview", "hired", "rejected"], interview: ["hired", "rejected"],
};

export default function Applicant() {
  const { id, appId } = useParams<{ id: string; appId: string }>();
  const { data: a, error, reload } = useApi<any>(`/applications/${appId}`); // opening marks it Viewed (APP-06)
  const { busy, error: actErr, run } = useAction();
  const [rejecting, setRejecting] = useState(false);
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!a) return <Loading />;
  if (!a.profile) return <Alert tone="warn">This applicant's profile is no longer available.</Alert>;
  const p = a.profile;
  const move = (body: Record<string, unknown>) => run(async () => { await api(`/applications/${appId}/status`, { body }); setRejecting(false); reload(); });
  return (
    <div className="space-y-6">
      <PageHeader title={p.name} subtitle={<>Applied {fmtDate(a.submittedAt)} for <Link href={`/companies/${id}/manage/jobs/${a.job.id}`} className="underline">{a.job.title}</Link> · expires {fmtDate(a.expiresAt)}</>}
        actions={<AppStatus status={a.status} />} />
      <Card title="Move this application">
        <div className="flex flex-wrap gap-2">
          {(NEXT[a.status] ?? []).map((s) => (
            <Button key={s} size="sm" variant={s === "rejected" ? "danger" : "secondary"} busy={busy} onClick={() => (s === "rejected" ? setRejecting(true) : move({ status: s }))}>
              {label("applicationStatus", s)}
            </Button>
          ))}
          {!NEXT[a.status] && <p className="text-sm text-muted">This application is closed.</p>}
        </div>
        <p className="mt-2 text-xs text-muted">Shortlisted and Interview restart the 30-day expiry. The applicant sees every change with its date, and the reason if you reject.</p>
        {rejecting && NEXT[a.status] ? (
          <RejectForm jobSkills={a.job.skills} afterInterview={a.status === "interview"} busy={busy} error={actErr}
            onSubmit={(r) => move({ status: "rejected", ...r })} onCancel={() => setRejecting(false)} />
        ) : <ErrorText error={actErr} />}
        {a.rejection && <p className="mt-2 text-sm"><b>Reason given:</b> {label("rejectionReason", a.rejection.reason)}{a.rejection.skills.length > 0 && ` (${a.rejection.skills.map((s: any) => s.name).join(", ")})`}</p>}
      </Card>
      {a.referral && (
        <Card title={<>Referral <ReferredTag /></>}>
          <p className="text-sm">Referred by <Link href={`/people/${a.referral.by.id}`} className="font-medium underline">{a.referral.by.name}</Link>{a.referral.by.title && `, ${a.referral.by.title}`} at {a.referral.company}, a verified employee when they agreed on {fmtDate(a.referral.at)}.</p>
          {a.referral.note && <p className="mt-2 whitespace-pre-line rounded-md bg-canvas px-3 py-2 text-sm italic">“{a.referral.note}”</p>}
        </Card>
      )}
      {a.note && <Card title="Note from the applicant"><p className="whitespace-pre-line text-sm">{a.note}</p></Card>}
      <Card title="Profile (latest)">
        <p className="text-sm">{p.headline}</p>
        <p className="text-sm text-muted">{[p.primaryRole?.name, p.location?.name].filter(Boolean).join(" · ")} {p.isFresher && <Badge tone="info">Fresher</Badge>}{p.isStudent && <Badge tone="info">Student</Badge>}</p>
        {p.contact && <p className="mt-2 text-sm">Contact: <a className="underline" href={`mailto:${p.contact.email}`}>{p.contact.email}</a>{p.contact.phone && ` · ${p.contact.phone}`}</p>}
        {p.summary && <p className="mt-3 whitespace-pre-line text-sm">{p.summary}</p>}
        {p.skills?.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{p.skills.map((s: any) => <Badge key={s.id}>{s.name}</Badge>)}</div>}
        <h3 className="mt-4 text-sm font-semibold">Experience</h3>
        <ul className="divide-y divide-line">
          {p.experience.map((e: any) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{e.title} · {e.company.name} · {fmtDate(e.startDate)} – {e.isCurrent ? "Present" : fmtDate(e.endDate)}</span>
              <EntryStatus status={e.status} exitStatus={e.exitStatus} />
            </li>
          ))}
        </ul>
        <h3 className="mt-4 text-sm font-semibold">Education and certifications (self-declared)</h3>
        {p.education.map((x: any) => <p key={x.id} className="text-sm">{x.degree}{x.field && `, ${x.field}`} · {x.institution} · {x.startYear}–{x.endYear ?? "present"}</p>)}
        {p.certifications.map((x: any) => <p key={x.id} className="text-sm">{x.name} · {x.issuer} · {fmtDate(x.issuedOn)}</p>)}
        <p className="mt-4 text-sm"><Link href={`/people/${a.userId}`} className="underline">Public profile</Link></p>
      </Card>
      <Card title="Timeline">
        <ol className="space-y-1 text-sm">{a.timeline.map((t: any, i: number) => <li key={i}>{label("applicationStatus", t.status)} · {fmtDate(t.at)}</li>)}</ol>
      </Card>
    </div>
  );
}
