"use client";
import Link from "next/link";
import { idFrom } from "@/lib/links";
import { useParams, useRouter } from "next/navigation";
import { LABELS, LIMITS } from "@connect/shared";
import { api, fmtDate, fmtMoney } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { industryLabel } from "@/lib/taxonomy";
import { EnrolmentBadge, priceText } from "@/components/courses";
import { Alert, Badge, Button, ButtonLink, Card, ErrorText, Loading, PageHeader } from "@/components/ui";

export function CourseView() {
  const id = idFrom(useParams<{ id: string }>().id);
  const router = useRouter();
  const { me } = useSession();
  const { data: c, error } = useApi<any>(`/courses/${id}`);
  const { busy, error: actErr, run } = useAction();
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!c) return <Loading />;
  const e = c.enrolment;
  const nextChapter = c.chapters.find((ch: any) => !ch.done)?.position ?? 1;
  const start = () => run(async () => { await api(`/courses/${id}/enrol`, { method: "POST" }); router.push(`/courses/${id}/chapters/1`); });
  const renew = () => run(async () => { await api(`/courses/${id}/renew`, { method: "POST" }); router.push(`/courses/${id}/exam`); });

  let action: React.ReactNode;
  if (!me) action = <><ButtonLink href="/login">Log in to start</ButtonLink><ButtonLink variant="secondary" href={`/courses/${id}/chapters/1`}>Preview chapter 1</ButtonLink></>;
  else if (isStaff(me)) action = me.account.platformRole === "admin" ? <ButtonLink href={`/admin/courses/${id}`}>Edit in the admin console</ButtonLink> : null;
  else if (c.badge?.status === "revoked") action = <Alert tone="bad">Your badge for this course was revoked.</Alert>;
  else if (c.badge?.status === "expired") action = c.free ? <Button busy={busy} onClick={renew}>Renew badge</Button> : <><Button disabled>Renew for {fmtMoney(Math.round((c.priceInr * LIMITS.courseRenewalPercent) / 100))}</Button><span className="self-center text-xs text-muted">Checkout is coming soon.</span></>;
  else if (e?.status === "passed") action = e.contentOpen ? <ButtonLink variant="secondary" href={`/courses/${id}/chapters/1`}>Revisit the chapters</ButtonLink> : null;
  else if (e?.status === "in_progress") action = <ButtonLink href={`/courses/${id}/chapters/${nextChapter}`}>{e.chaptersDone ? `Continue with chapter ${nextChapter}` : "Start chapter 1"}</ButtonLink>;
  else if (e?.status === "exam_open") action = <><ButtonLink href={`/courses/${id}/exam`}>Go to the exam</ButtonLink><ButtonLink variant="secondary" href={`/courses/${id}/chapters/1`}>Revisit the chapters</ButtonLink></>;
  else if (c.free) action = <><Button busy={busy} onClick={start}>{e?.status === "closed" ? "Start again" : "Start course · Free"}</Button></>;
  else action = <><Button disabled>Buy for {fmtMoney(c.priceInr)}</Button><ButtonLink variant="secondary" href={`/courses/${id}/chapters/1`}>Preview chapter 1</ButtonLink><span className="self-center text-xs text-muted">Checkout is coming soon.</span></>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {c.coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.coverUrl} alt="" className="max-h-64 w-full rounded-lg object-cover" />
      )}
      <PageHeader title={c.title} subtitle={<span className="flex flex-wrap items-center gap-1.5">
        <Badge tone={c.free ? "good" : "info"}>{priceText(c)}</Badge><Badge>{LABELS.courseLevel[c.level as keyof typeof LABELS.courseLevel]}</Badge>
        <span>{industryLabel(c.industry)}</span>{c.roles.length > 0 && <span>· For {c.roles.map((r: any) => r.name).join(", ")}</span>}
        <EnrolmentBadge c={c} />
      </span>} />
      {c.status === "retired" && <Alert tone="warn">This course is no longer offered. Learners already enrolled keep their access.</Alert>}

      {c.badge?.status === "active" && (
        <Card title="Your badge">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-accent-100 text-2xl text-accent-700" aria-hidden>★</span>
            <div>
              <div className="font-semibold">Passed · {c.badge.band} ({c.badge.score}%)</div>
              <div className="text-muted">Earned {fmtDate(c.badge.issuedAt)} · valid until {fmtDate(c.badge.expiresAt)}. It shows on your profile as a verified course.</div>
            </div>
            <div className="ml-auto flex gap-2">
              <a href={`/api/certificates/${c.badge.verifyCode}/pdf`} className="inline-flex items-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700">Download certificate</a>
              <ButtonLink variant="secondary" href={`/certificates/${c.badge.verifyCode}`}>Verification page</ButtonLink>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <p className="whitespace-pre-line text-sm">{c.summary}</p>
        <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          <li>📖 {c.chapterCount} chapters, one page each</li>
          <li>⏱ Final exam: {c.questionsDrawn} questions in {c.timeLimitMin} minutes, pass mark {c.passMark}%</li>
          <li>🔁 {LIMITS.courseAttemptsIncluded} attempts included, {LIMITS.courseRetakeWaitHours} hours apart</li>
          <li>📅 Finish the chapters within {LIMITS.courseFinishMonths} months of starting</li>
          <li>🗓 Take the exam within {LIMITS.courseExamWindowMonths} months of finishing the chapters</li>
          <li>🏅 Badge and certificate valid for {LIMITS.courseBadgeYears} years</li>
          {c.certification && <li>✅ Counts as <b>{c.certification.name}</b> for jobs that require it</li>}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">{action}</div>
        {e && e.status !== "passed" && e.status !== "closed" && (
          <p className="mt-2 text-xs text-muted">{e.status === "exam_open" ? `Chapters and exam open until ${fmtDate(e.examClosesAt)}.` : `Finish the chapters by ${fmtDate(e.accessUntil)}.`}</p>
        )}
        {e?.status === "closed" && <p className="mt-2 text-xs text-muted">Your access ended on {fmtDate(e.accessUntil)}.</p>}
        <ErrorText error={actErr} />
      </Card>

      <Card title="Chapters">
        <ol className="divide-y divide-line">
          {c.chapters.map((ch: any) => (
            <li key={ch.position} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="flex items-center gap-2">
                <span className={`grid h-6 w-6 place-items-center rounded-full text-xs ${ch.done ? "bg-green-100 text-green-800" : "bg-canvas text-muted"}`}>{ch.done ? "✓" : ch.position}</span>
                {ch.unlocked ? <Link href={`/courses/${id}/chapters/${ch.position}`} className="hover:underline">{ch.title}</Link> : <span className="text-muted">{ch.title}</span>}
                {ch.position === 1 && !e && <Badge tone="info">Free preview</Badge>}
              </span>
              {!ch.unlocked && <span className="text-xs text-muted" aria-label="Locked">🔒</span>}
            </li>
          ))}
          <li className="flex items-center gap-2 py-2 text-sm">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-accent-100 text-xs text-accent-700">✎</span>
            {e && c.exam ? <Link href={`/courses/${id}/exam`} className="font-medium hover:underline">Final exam</Link> : <span className="font-medium text-muted">Final exam</span>}
          </li>
        </ol>
      </Card>
    </div>
  );
}
