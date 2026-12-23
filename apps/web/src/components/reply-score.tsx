"use client";
import Link from "next/link";
import { LABELS, LIMITS } from "@connect/shared";
import { Alert, Badge, Card } from "@/components/ui";

const TONE = { fast: "good", usually: "info", rarely: "warn" } as const;
type Level = keyof typeof TONE;
export interface ReplyScore { level: Level | null; rate: number | null; medianDays: number | null }

const speed = (days: number | null) => {
  if (days == null) return null;
  if (days <= 1) return "within a day";
  const n = Math.round(days);
  return `in about ${n} day${n === 1 ? "" : "s"}`;
};
const RULE = `Counts applications made on Cohort in the last ${LIMITS.replyScoreWindowDays / 30} months. An answer means shortlisted, invited to interview, hired, rejected or told the position is filled. Opening an application is not an answer.`;

/** One-line version for job cards. Shows nothing until there is a score. */
export function ReplyBadge({ score }: { score: ReplyScore | null }) {
  if (!score?.level) return null;
  return <Badge tone={TONE[score.level]}>{LABELS.replyLevel[score.level]} · answers {score.rate}% of applicants</Badge>;
}

/** Next to the Apply button on a job. */
export function ReplyLine({ score, companyId }: { score: ReplyScore | null; companyId: string }) {
  if (!score) return null;
  if (!score.level) return <p className="mt-2 text-xs text-muted">Reply score: not enough applications yet.</p>;
  const s = speed(score.medianDays);
  return (
    <div className="mt-3 border-t border-line pt-3 text-sm">
      <Badge tone={TONE[score.level]}>{LABELS.replyLevel[score.level]}</Badge>
      <p className="mt-1">Answers <b>{score.rate}%</b> of applicants{s && <>, usually <b>{s}</b></>}. <Link href={`/companies/${companyId}#reply-score`} className="text-xs text-muted underline">How this works</Link></p>
    </div>
  );
}

function Numbers({ score }: { score: ReplyScore }) {
  if (!score.level) return <p className="text-sm text-muted">Not enough applications yet. The score appears once at least {LIMITS.replyScoreMinApplications} applications count.</p>;
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
      <div><div className="text-3xl font-semibold text-brand-800">{score.rate}%</div><div className="text-sm text-muted">of applicants get an answer</div></div>
      {score.medianDays != null && <div><div className="text-3xl font-semibold text-brand-800">{score.medianDays <= 1 ? "1 day" : `${Math.round(score.medianDays)} days`}</div><div className="text-sm text-muted">{score.medianDays <= 1 ? "or less, typical wait" : "typical wait"} for an answer</div></div>}
    </div>
  );
}

/** Company page. */
export function ReplyScoreCard({ score }: { score: ReplyScore | null }) {
  if (!score) return null;
  return (
    <div id="reply-score" className="scroll-mt-24">
      <Card title="Reply score" actions={score.level && <Badge tone={TONE[score.level]}>{LABELS.replyLevel[score.level]}</Badge>}>
        <Numbers score={score} />
        <p className="mt-3 text-xs text-muted">{RULE} An application with no answer after {LIMITS.replyScoreGraceDays} days counts as unanswered until the company replies.</p>
      </Card>
    </div>
  );
}

/** Manage page: the same score with what is behind it and what to do next. */
export function ReplyScoreManageCard({ score, detail }: { score: ReplyScore | null; detail: { counted: number; answered: number; waiting: number; overdue: number } | null }) {
  if (!score || !detail) return null;
  return (
    <Card title="Your reply score" actions={score.level && <Badge tone={TONE[score.level]}>{LABELS.replyLevel[score.level]}</Badge>}>
      <Numbers score={score} />
      <p className="mt-3 text-sm">{detail.answered} of {detail.counted} counted applications answered. {detail.waiting} waiting for an answer.</p>
      {detail.overdue > 0 && (
        <div className="mt-3"><Alert tone="warn">
          {detail.overdue} {detail.overdue === 1 ? "application has" : "applications have"} waited more than {LIMITS.replyScoreGraceDays} days and {detail.overdue === 1 ? "lowers" : "lower"} your score. Shortlist, invite or reject from the Jobs tab before {detail.overdue === 1 ? "it expires" : "they expire"}.
        </Alert></div>
      )}
      <p className="mt-3 text-xs text-muted">Shown on your company page and on your jobs. {RULE}</p>
    </Card>
  );
}
