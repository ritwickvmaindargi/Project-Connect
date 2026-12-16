"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { LIMITS } from "@connect/shared";
import { api, fmtDate, salaryText } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Badge, Button, ButtonLink, Card, ErrorText, Loading, TextArea, VerifiedBadge } from "@/components/ui";
import { AppStatus, label } from "@/components/status";
import { ReportButton } from "@/components/ReportButton";

const yn = (v: boolean | null) => (v == null ? "Not stated" : v ? "Yes" : "No");
const ACTIVE = ["applied", "viewed", "shortlisted", "interview"];

export default function JobDetail() {
  const { id } = useParams<{ id: string }>();
  const { me, refresh } = useSession();
  const { data: j, error, reload } = useApi<any>(`/jobs/${id}`);
  const [note, setNote] = useState("");
  const [applying, setApplying] = useState(false);
  const { busy, error: actErr, run } = useAction();
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!j) return <Loading />;
  const active = j.myApplications.find((a: any) => ACTIVE.includes(a.status));
  const p = j.policies ?? {};
  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="space-y-6 md:col-span-2">
        {j.status === "finalized" && <Alert tone="warn">Position finalized{j.hiredCount != null && ` (${j.hiredCount} hired)`}. This job is no longer taking applications.</Alert>}
        {j.status === "deleted" && <Alert tone="warn">Job removed by the company.</Alert>}
        {j.status === "auto_closed" && <Alert tone="warn">This job has closed.</Alert>}
        <Card>
          <h1 className="text-2xl font-semibold text-brand-800">{j.title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <Link href={`/companies/${j.company.id}`} className="underline">{j.company.name}</Link> <VerifiedBadge verified={j.company.verified} />
            {j.company.type === "agency" && <Badge>{j.hiringType === "on_behalf_of_client" ? `On behalf of a client${j.clientName ? `: ${j.clientName}` : ""}` : "Direct hire by agency"}</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted">Posted {fmtDate(j.publishedAt)}{j.termsUpdatedAt && <> · Pay or visa terms updated {fmtDate(j.termsUpdatedAt)}</>}</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">Salary</dt><dd className="font-semibold text-accent-700">{salaryText(j.salary)}</dd></div>
            <div><dt className="text-muted">Visa sponsorship</dt><dd>{yn(j.visaSponsorship)}</dd></div>
            <div><dt className="text-muted">Hires foreign nationals</dt><dd>{yn(j.hiringForeigners)}</dd></div>
            <div><dt className="text-muted">Relocation support</dt><dd>{yn(j.relocationSupport)}</dd></div>
            <div><dt className="text-muted">Location</dt><dd>{j.locations.map((l: any) => l.name).join(", ")}</dd></div>
            <div><dt className="text-muted">Work mode</dt><dd>{label("workMode", j.workMode)}</dd></div>
            <div><dt className="text-muted">Type</dt><dd>{label("employmentType", j.employmentType)}</dd></div>
            <div><dt className="text-muted">Experience</dt><dd>{j.experience.min}–{j.experience.max} years</dd></div>
            <div><dt className="text-muted">Openings</dt><dd>{j.openings}</dd></div>
          </dl>
          {j.skills.length > 0 && <div className="mt-4 flex flex-wrap gap-1">{j.skills.map((s: any) => <Badge key={s.id} tone="info">{s.name}</Badge>)}</div>}
          <div className="mt-4 whitespace-pre-line text-sm">{j.description}</div>
        </Card>
        <Card title="Company policies">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">Notice period</dt><dd>{p.noticePeriodDays != null ? `${p.noticePeriodDays} days` : "Not stated"}</dd></div>
            <div><dt className="text-muted">Notice buyout</dt><dd>{yn(p.buyoutAllowed ?? null)}</dd></div>
            <div><dt className="text-muted">Probation</dt><dd>{p.probationMonths != null ? `${p.probationMonths} months` : "Not stated"}</dd></div>
          </dl>
        </Card>
      </div>
      <aside className="space-y-4">
        <Card>
          <p className="text-sm text-muted">{j.counters.applications} applications · {j.counters.reviewed} reviewed</p>
          {j.canManage ? <div className="mt-3"><ButtonLink href={`/companies/${j.company.id}/manage/jobs/${j.id}`}>Manage this job</ButtonLink></div>
          : j.status !== "open" ? null
          : !me ? <div className="mt-3"><ButtonLink href="/signup">Join to apply</ButtonLink></div>
          : active ? null
          : me.applyReadiness.length ? <Alert tone="warn">To apply: {me.applyReadiness.join("; ")}. <Link href="/me" className="underline">Edit profile</Link></Alert>
          : applying ? (
            <div className="mt-3 space-y-2">
              <p className="text-sm">Your profile is your resume. The company sees it as it is now, plus your email and phone so they can contact you.</p>
              <TextArea label="Note (optional)" value={note} maxLength={LIMITS.applicationNoteMax} onChange={(e) => setNote(e.target.value)} hint={`${note.length}/${LIMITS.applicationNoteMax}`} />
              <ErrorText error={actErr} />
              <Button busy={busy} onClick={() => run(async () => { await api(`/jobs/${id}/apply`, { body: { note: note || null } }); setApplying(false); reload(); refresh(); })}>Send application</Button>
            </div>
          ) : <div className="mt-3"><Button onClick={() => setApplying(true)} disabled={!me.account.emailVerified}>Apply</Button>{!me.account.emailVerified && <p className="mt-1 text-xs text-muted">Verify your email to apply.</p>}</div>}
        </Card>
        {j.myApplications.map((a: any) => (
          <Card key={a.id} title={<span className="flex items-center gap-2">Your application <AppStatus status={a.status} /></span>}>
            <ol className="space-y-1 border-l-2 border-line pl-3 text-sm">
              {a.timeline.map((t: any, i: number) => <li key={i}><b>{label("applicationStatus", t.status)}</b> <span className="text-muted">· {fmtDate(t.at)}</span></li>)}
            </ol>
            {ACTIVE.includes(a.status) && (
              <div className="mt-3 space-y-2">
                <p className="text-xs text-muted">If the company does not move it forward, it expires on {fmtDate(a.expiresAt)}.</p>
                <Button size="sm" variant="danger" busy={busy} onClick={() => confirm("Withdraw your application?") && run(async () => { await api(`/applications/${a.id}/withdraw`, { method: "POST" }); reload(); })}>Withdraw</Button>
              </div>
            )}
          </Card>
        ))}
        <ReportButton targetType="job" targetId={j.id} />
      </aside>
    </div>
  );
}
