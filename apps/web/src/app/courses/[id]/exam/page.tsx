"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LIMITS } from "@connect/shared";
import { api, fmtDate, fmtMoney } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Alert, Button, ButtonLink, Card, Checkbox, ErrorText, Loading, PageHeader, TextArea } from "@/components/ui";

const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** COU-17 to COU-24: timed exam, scored on the server; a pass offers Share to feed (on by default). */
export default function Exam() {
  const { id } = useParams<{ id: string }>();
  const { data: ex, error, reload } = useApi<any>(`/courses/${id}/exam`);
  const [attempt, setAttempt] = useState<any>(null);
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [result, setResult] = useState<any>(null);
  const [now, setNow] = useState(Date.now());
  const { busy, error: actErr, run } = useAction();
  const submitting = useRef(false);

  useEffect(() => { if (ex?.attempt && !attempt && !result) setAttempt(ex.attempt); }, [ex, attempt, result]);
  useEffect(() => { if (!attempt) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [attempt]);

  const submit = useCallback(() => {
    if (!attempt || submitting.current) return;
    submitting.current = true;
    run(async () => {
      const r = await api<any>(`/courses/${id}/exam/${attempt.id}/submit`, { body: { answers } });
      setResult(r); setAttempt(null); setAnswers({});
    }).finally(() => { submitting.current = false; });
  }, [attempt, answers, id, run]);

  const left = attempt ? new Date(attempt.dueAt).getTime() - now : 0;
  useEffect(() => { if (attempt && left <= 0) submit(); }, [attempt, left, submit]); // the exam submits itself when time runs out

  if (error) return <div className="mx-auto max-w-3xl space-y-3"><Alert tone="warn">{error.message}</Alert><Link href={`/courses/${id}`} className="text-sm underline">Back to the course</Link></div>;
  if (!ex) return <Loading />;

  if (result) return <Result id={id} r={result} onBack={() => { setResult(null); reload(); }} />;

  if (attempt) {
    const answered = attempt.questions.filter((q: any) => (answers[q.id] ?? []).length).length;
    return (
      <div className="mx-auto max-w-3xl">
        <div className="sticky top-0 z-10 -mx-4 mb-4 flex items-center justify-between border-b border-line bg-white/95 px-4 py-2 backdrop-blur">
          <span className="text-sm font-medium">{ex.course.title} · Final exam</span>
          <span className="text-sm text-muted">{answered}/{attempt.questions.length} answered</span>
          <span role="timer" aria-live="off" className={`rounded-md px-2 py-1 font-mono text-lg font-semibold ${left < 60e3 ? "bg-red-50 text-red-700" : "bg-brand-50 text-brand-700"}`}>⏱ {mmss(left)}</span>
        </div>
        <ol className="space-y-4">
          {attempt.questions.map((q: any, i: number) => (
            <li key={q.id}><Card>
              <p className="mb-2 font-medium">{i + 1}. {q.text}</p>
              {q.multiple && <p className="mb-2 text-xs text-muted">Choose all that apply.</p>}
              <div className="space-y-1.5">
                {q.options.map((o: string, k: number) => {
                  const chosen = (answers[q.id] ?? []).includes(k);
                  return q.multiple
                    ? <Checkbox key={k} label={o} checked={chosen} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.checked ? [...(answers[q.id] ?? []), k] : (answers[q.id] ?? []).filter((x) => x !== k) })} />
                    : <label key={k} className="flex cursor-pointer items-center gap-2 text-sm"><input type="radio" name={q.id} checked={chosen} onChange={() => setAnswers({ ...answers, [q.id]: [k] })} className="accent-brand-600" />{o}</label>;
                })}
              </div>
            </Card></li>
          ))}
        </ol>
        <ErrorText error={actErr} />
        <div className="mt-4 flex items-center gap-3">
          <Button busy={busy} onClick={submit}>Submit answers</Button>
          {answered < attempt.questions.length && <span className="text-sm text-muted">{attempt.questions.length - answered} unanswered</span>}
        </div>
      </div>
    );
  }

  const reason: Record<string, string> = {
    passed: "You have passed this exam.",
    chapters_not_done: "Finish all chapters to open the exam.",
    window_closed: "The exam window has closed.",
    no_attempts_left: "You have used all your attempts.",
    wait: `You can try again from ${ex.nextAttemptAt ? new Date(ex.nextAttemptAt).toLocaleString("en-IN") : "tomorrow"}.`,
  };
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Final exam" subtitle={<Link href={`/courses/${id}`} className="hover:underline">{ex.course.title}</Link>} />
      <Card>
        <ul className="space-y-1 text-sm">
          <li><b>{ex.questions}</b> questions, <b>{ex.timeLimitMin} minutes</b>. The timer starts when you begin and the exam submits itself when time runs out.</li>
          <li>Pass mark: <b>{ex.passMark}%</b>. Attempts left: <b>{ex.attemptsLeft}</b> of {ex.attemptsAllowed}, at least {LIMITS.courseRetakeWaitHours} hours apart.</li>
          {ex.closesAt && <li>Take it by <b>{fmtDate(ex.closesAt)}</b>. The chapters stay open until then.</li>}
        </ul>
        {ex.blocked && ex.blocked !== "attempt_open" && <div className="mt-3"><Alert tone={ex.blocked === "passed" ? "good" : "warn"}>{reason[ex.blocked]}</Alert></div>}
        <ErrorText error={actErr} />
        <div className="mt-4 flex flex-wrap gap-2">
          {ex.canStart && <Button busy={busy} onClick={() => run(async () => { const a = await api<any>(`/courses/${id}/exam/start`, { method: "POST" }); setNow(Date.now()); setAttempt(a); })}>Start the exam</Button>}
          {ex.blocked === "no_attempts_left" && (ex.course.priceInr === 0
            ? <Button busy={busy} onClick={() => run(async () => { await api(`/courses/${id}/retake-pack`, { method: "POST" }); reload(); })}>Get {LIMITS.courseRetakePackAttempts} more attempts (free)</Button>
            : <><Button disabled>Buy {LIMITS.courseRetakePackAttempts} more attempts for {fmtMoney(ex.retakePackPriceInr)}</Button><span className="self-center text-xs text-muted">Checkout is coming soon.</span></>)}
          {ex.blocked === "chapters_not_done" && <ButtonLink href={`/courses/${id}`}>Back to the chapters</ButtonLink>}
        </div>
      </Card>
      {ex.history.length > 0 && (
        <Card title="Your attempts">
          <ul className="divide-y divide-line text-sm">{ex.history.map((h: any, i: number) => <li key={h.id} className="flex justify-between py-1.5"><span>Attempt {i + 1} · {new Date(h.submittedAt).toLocaleString("en-IN")}</span><span className={h.passed ? "text-green-700" : "text-muted"}>{h.score}% {h.passed ? "· Passed" : ""}</span></li>)}</ul>
          <p className="mt-2 text-xs text-muted">Only you can see your scores.</p>
        </Card>
      )}
    </div>
  );
}

function Result({ id, r, onBack }: { id: string; r: any; onBack: () => void }) {
  const [share, setShare] = useState(true);
  const [note, setNote] = useState("");
  const [shared, setShared] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  if (!r.passed) return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Not passed this time" />
      <Card>
        <p className="text-lg">You scored <b>{r.score}%</b> ({r.correct} of {r.total} right). The pass mark is {r.passMark}%.</p>
        {r.late && <p className="mt-1 text-sm text-muted">Time ran out before your answers arrived, so they were not counted.</p>}
        {r.weakChapters.length > 0 && <div className="mt-3 text-sm">Review these chapters: <ul className="mt-1 list-disc pl-5">{r.weakChapters.map((c: any) => <li key={c.position}><Link className="underline" href={`/courses/${id}/chapters/${c.position}`}>{c.title}</Link></li>)}</ul></div>}
        <p className="mt-3 text-sm text-muted">{r.attemptsLeft ? `${r.attemptsLeft} attempt${r.attemptsLeft > 1 ? "s" : ""} left. Next one opens ${r.nextAttemptAt ? new Date(r.nextAttemptAt).toLocaleString("en-IN") : "in 24 hours"}.` : "No attempts left."} Your score is never shown on your profile.</p>
        <div className="mt-4"><Button variant="secondary" onClick={onBack}>Back to the exam page</Button></div>
      </Card>
    </div>
  );
  const done = () => run(async () => {
    if (share) { const s = await api<any>(`/me/course-badges/${r.badge.id}/share`, { body: { note: note || null } }); setShared(s.postId); }
    else setShared("skip");
  });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="You passed! 🎉" />
      <Card>
        <p className="text-lg">You scored <b>{r.score}%</b> · <b>{r.band}</b>.</p>
        <p className="mt-1 text-sm text-muted">Your verified badge is on your profile, valid until {fmtDate(r.badge.expiresAt)}.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href={`/api/certificates/${r.badge.verifyCode}/pdf`} className="inline-flex items-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700">Download certificate (PDF)</a>
          <ButtonLink variant="secondary" href={`/certificates/${r.badge.verifyCode}`}>Verification page</ButtonLink>
        </div>
      </Card>
      <Card title="Share to your feed">
        {shared ? (
          shared === "skip" ? <p className="text-sm text-muted">Not shared. You can find your badge on your profile.</p>
            : <Alert tone="good">Shared. <Link href={`/posts/${shared}`} className="underline">View the post</Link></Alert>
        ) : (
          <div className="space-y-3">
            <Checkbox label="Post this achievement to my feed" checked={share} onChange={(e) => setShare(e.target.checked)} />
            {share && <TextArea label="Add a note (optional)" value={note} maxLength={LIMITS.achievementNoteMax} onChange={(e) => setNote(e.target.value)} />}
            <ErrorText error={error} />
            <Button busy={busy} onClick={done}>{share ? "Post and continue" : "Continue without posting"}</Button>
            <p className="text-xs text-muted">Achievement posts do not count toward your {LIMITS.dailyDiaries} posts a day.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
