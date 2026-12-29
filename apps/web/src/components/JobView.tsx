"use client";
import Link from "next/link";
import { companyPath, idFrom } from "@/lib/links";
import { useParams } from "next/navigation";
import { useState } from "react";
import { LIMITS } from "@connect/shared";
import { api, fmtDate, salaryText } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { Alert, Badge, Button, ButtonLink, Card, ErrorText, ListedByBadge, Loading, TextArea, VerifiedBadge } from "@/components/ui";
import { AppStatus, label } from "@/components/status";
import { ReportButton } from "@/components/ReportButton";
import { RejectionNote } from "@/components/rejection";
import { SaveJobButton } from "@/components/SaveJobButton";
import { SkillFitPanel } from "@/components/SkillFit";
import { CourseSuggestions } from "@/components/courses";
import { ReplyLine } from "@/components/reply-score";
import { ReferralCard } from "@/components/referrals";
import { AgeConfirm } from "@/components/AgeConfirm";

const yn = (v: boolean | null) => (v == null ? "Not stated" : v ? "Yes" : "No");
const ACTIVE = ["applied", "viewed", "shortlisted", "interview"];

/** Jobs listed by the platform: apply on the employer's own site (20 Dec). */
function ListedApply({ j, me, back }: { j: any; me: any; back: string }) {
  const [went, setWent] = useState<string | null>(null);
  const click = j.myApplyClick?.at ?? went;
  return (
    <Card>
      <p className="text-sm">{j.company.name} lists this job for <b>{j.employerName}</b>. You apply on {j.employerName}&apos;s own site.</p>
      {j.canManage ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-muted">{j.applyClicks ?? 0} members went to apply.</p>
          <ButtonLink href="/admin?tab=jobs">Manage in the admin console</ButtonLink>
        </div>
      ) : j.status !== "open" ? null
      : !me ? <div className="mt-3"><ButtonLink href={`/signup?next=${back}`}>Sign up to apply</ButtonLink><p className="mt-2 text-xs text-muted">Already a member? <Link href={`/login?next=${back}`} className="underline">Log in</Link></p></div>
      : isStaff(me) ? <p className="mt-3 text-sm text-muted">Admin accounts cannot apply for jobs.</p>
      : !me.account.adultConfirmed ? <AgeConfirm />
      : j.viewerMissingCertifications.length ? (
        <div className="mt-3"><Alert tone="warn">
          You can apply once your profile has {j.viewerMissingCertifications.map((c: any) => c.name).join(" and ")}. <Link href="/me?edit=1" className="underline">Add a certification</Link>
          {j.viewerMissingCertifications.filter((c: any) => c.courseId).map((c: any) => <span key={c.id}> · <Link href={`/courses/${c.courseId}`} className="font-medium underline">Get {c.name} with our course</Link></span>)}
        </Alert></div>
      ) : (
        <div className="mt-3 space-y-2">
          <a href={j.applyUrl} target="_blank" rel="noopener noreferrer"
            onClick={() => { api(`/jobs/${j.id}/apply-click`, { method: "POST" }).then(() => setWent(new Date().toISOString())).catch(() => {}); }}
            className="inline-flex items-center rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            Apply on {j.employerName}&apos;s site ↗
          </a>
          {click && <p className="text-xs text-muted">You went to apply on {fmtDate(click)}.</p>}
        </div>
      )}
    </Card>
  );
}

export function JobView() {
  const id = idFrom(useParams<{ id: string }>().id);
  const { me, refresh } = useSession();
  const { data: j, error, reload } = useApi<any>(`/jobs/${id}`);
  const [note, setNote] = useState("");
  const [applying, setApplying] = useState(false);
  const { busy, error: actErr, run } = useAction();
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!j) return <Loading />;
  const active = j.myApplications.find((a: any) => ACTIVE.includes(a.status));
  const p = j.policies ?? {};
  const listed = j.listedByPlatform;
  const back = encodeURIComponent(`/jobs/${j.id}`);
  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="space-y-6 md:col-span-2">
        {j.status === "finalized" && <Alert tone="warn">Position finalized{j.hiredCount != null && ` (${j.hiredCount} hired)`}. This job is no longer taking applications.</Alert>}
        {j.status === "deleted" && <Alert tone="warn">Job removed by the company.</Alert>}
        {j.status === "auto_closed" && <Alert tone="warn">This job has closed.</Alert>}
        <Card>
          <h1 className="text-2xl font-semibold text-brand-800">{j.title}</h1>
          {listed ? (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{j.employerName}</span> <Link href={companyPath(j.company)}><ListedByBadge name={j.company.name} /></Link>
            </div>
          ) : <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <Link href={companyPath(j.company)} className="underline">{j.company.name}</Link> <VerifiedBadge verified={j.company.verified} />
            {j.company.type === "agency" && (j.hiringType === "on_behalf_of_client" && j.clientCompany
              ? <Badge>On behalf of <Link href={companyPath(j.clientCompany)} className="underline">{j.clientCompany.name}</Link></Badge>
              : <Badge>{j.hiringType === "on_behalf_of_client" ? `On behalf of a client${j.clientName ? `: ${j.clientName}` : ""}` : "Direct hire by agency"}</Badge>)}
          </div>}
          <p className="mt-1 text-sm text-muted">Posted {fmtDate(j.publishedAt)}{j.termsUpdatedAt && <> · Pay or visa terms updated {fmtDate(j.termsUpdatedAt)}</>}</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">Salary</dt><dd className="font-semibold text-accent-700">{listed && j.salary.min == null ? "Not disclosed" : salaryText(j.salary)}</dd></div>
            <div><dt className="text-muted">Visa sponsorship</dt><dd>{yn(j.visaSponsorship)}</dd></div>
            <div><dt className="text-muted">Hires foreign nationals</dt><dd>{yn(j.hiringForeigners)}</dd></div>
            <div><dt className="text-muted">Relocation support</dt><dd>{yn(j.relocationSupport)}</dd></div>
            <div><dt className="text-muted">Location</dt><dd>{j.locations.map((l: any) => l.name).join(", ")}</dd></div>
            <div><dt className="text-muted">Work mode</dt><dd>{label("workMode", j.workMode)}</dd></div>
            <div><dt className="text-muted">Type</dt><dd>{label("employmentType", j.employmentType)}</dd></div>
            <div><dt className="text-muted">Experience</dt><dd>{j.experience.min}–{j.experience.max} years</dd></div>
            <div><dt className="text-muted">Openings</dt><dd>{j.openings}</dd></div>
          </dl>
          {j.requiredCertifications.length > 0 && (
            <div className="mt-4 rounded-md border border-accent-100 bg-accent-50 p-3 text-sm">
              <div className="font-medium">Must-have certifications</div>
              <ul className="mt-1 space-y-0.5">
                {j.requiredCertifications.map((c: any) => {
                  const missing = j.viewerMissingCertifications.some((m: any) => m.id === c.id);
                  return <li key={c.id}>{me && !j.canManage ? (missing ? <span className="text-red-700">✗ </span> : <span className="text-green-700">✓ </span>) : "• "}{c.name} <span className="text-muted">· {c.issuer}</span></li>;
                })}
              </ul>
              <p className="mt-1 text-xs text-muted">Applicants need these on their profile, and not expired.</p>
            </div>
          )}
          {j.viewerFit ? <SkillFitPanel fit={j.viewerFit} readFromAd={!!j.fromCareerBoard} onChange={reload} />
          : j.skills.length > 0 && <div className="mt-4 flex flex-wrap gap-1">{j.skills.map((s: any) => <Badge key={s.id} tone="info">{s.name}</Badge>)}</div>}
          <div className="mt-4 whitespace-pre-line text-sm">{j.description}</div>
          {j.detailsLocked && (
            <div className="mt-4 rounded-md border border-brand-100 bg-brand-50 p-4 text-sm">
              <p className="font-semibold text-brand-800">Sign up free to see the full job and apply</p>
              <p className="mt-1 text-muted">Members see the whole description and the link to apply on {j.employerName}&apos;s site, and can save jobs and get alerts.</p>
              <div className="mt-3 flex flex-wrap gap-2"><ButtonLink href={`/signup?next=${back}`}>Sign up to apply</ButtonLink><ButtonLink href={`/login?next=${back}`} variant="secondary">Log in</ButtonLink></div>
            </div>
          )}
        </Card>
        {!listed && <Card title="Company policies">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">Notice period</dt><dd>{p.noticePeriodDays != null ? `${p.noticePeriodDays} days` : "Not stated"}</dd></div>
            <div><dt className="text-muted">Notice buyout</dt><dd>{yn(p.buyoutAllowed ?? null)}</dd></div>
            <div><dt className="text-muted">Probation</dt><dd>{p.probationMonths != null ? `${p.probationMonths} months` : "Not stated"}</dd></div>
          </dl>
        </Card>}
      </div>
      <aside className="space-y-4">
        {listed ? <ListedApply j={j} me={me} back={back} /> : <Card>
          <p className="text-sm text-muted">{j.counters.applications} applications · {j.counters.reviewed} reviewed</p>
          {j.canManage ? <div className="mt-3"><ButtonLink href={`/companies/${j.company.id}/manage/jobs/${j.id}`}>Manage this job</ButtonLink></div>
          : j.status !== "open" ? null
          : !me ? <div className="mt-3"><ButtonLink href="/signup">Join to apply</ButtonLink></div>
          : isStaff(me) ? <p className="mt-3 text-sm text-muted">Admin accounts cannot apply for jobs.</p>
          : active ? null
          : !me.account.adultConfirmed ? <AgeConfirm />
          : me.applyReadiness.length ? <Alert tone="warn">To apply: {me.applyReadiness.join("; ")}. <Link href="/me?edit=1" className="underline">Edit profile</Link></Alert>
          : j.viewerMissingCertifications.length ? (
            <div className="mt-3"><Alert tone="warn">
              You can apply once your profile has {j.viewerMissingCertifications.map((c: any) => c.name).join(" and ")}. <Link href="/me?edit=1" className="underline">Add a certification</Link>
              {j.viewerMissingCertifications.filter((c: any) => c.courseId).map((c: any) => <span key={c.id}> · <Link href={`/courses/${c.courseId}`} className="font-medium underline">Get {c.name} with our course</Link></span>)}
            </Alert></div>
          )
          : applying ? (
            <div className="mt-3 space-y-2">
              <p className="text-sm">Your profile is your resume. The company sees it as it is now, plus your email and phone so they can contact you.</p>
              <TextArea label="Note (optional)" value={note} maxLength={LIMITS.applicationNoteMax} onChange={(e) => setNote(e.target.value)} hint={`${note.length}/${LIMITS.applicationNoteMax}`} />
              <ErrorText error={actErr} />
              <Button busy={busy} onClick={() => run(async () => { await api(`/jobs/${id}/apply`, { body: { note: note || null } }); setApplying(false); reload(); refresh(); })}>Send application</Button>
            </div>
          ) : <div className="mt-3"><Button onClick={() => setApplying(true)} disabled={!me.account.emailVerified}>Apply</Button>{!me.account.emailVerified && <p className="mt-1 text-xs text-muted">Verify your email to apply.</p>}</div>}
          <ReplyLine score={j.companyReplyScore} companyId={j.company.id} />
        </Card>}
        <ReferralCard job={j} me={me} />
        {j.myApplications.map((a: any) => (
          <Card key={a.id} title={<span className="flex items-center gap-2">Your application <AppStatus status={a.status} /></span>}>
            <ol className="space-y-1 border-l-2 border-line pl-3 text-sm">
              {a.timeline.map((t: any, i: number) => <li key={i}><b>{label("applicationStatus", t.status)}</b> <span className="text-muted">· {fmtDate(t.at)}</span></li>)}
            </ol>
            <RejectionNote rejection={a.rejection} />
            {ACTIVE.includes(a.status) && (
              <div className="mt-3 space-y-2">
                <p className="text-xs text-muted">If the company does not move it forward, it expires on {fmtDate(a.expiresAt)}.</p>
                <Button size="sm" variant="danger" busy={busy} onClick={() => confirm("Withdraw your application?") && run(async () => { await api(`/applications/${a.id}/withdraw`, { method: "POST" }); reload(); })}>Withdraw</Button>
              </div>
            )}
          </Card>
        ))}
        {me && !j.canManage && <SaveJobButton jobId={j.id} saved={j.viewerSaved} />}
        <ReportButton targetType="job" targetId={j.id} />
        {me && !isStaff(me) && !j.canManage && <CourseSuggestions />}
      </aside>
    </div>
  );
}

