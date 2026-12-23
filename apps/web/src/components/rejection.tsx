"use client";
import Link from "next/link";
import { useState } from "react";
import { LABELS, LIMITS, REJECTION_REASONS, REJECTION_REASON_MESSAGES, type RejectionReason } from "@connect/shared";
import type { ApiError } from "@/lib/api";
import { useTaxonomy } from "@/lib/taxonomy";
import { priceText } from "./courses";
import { Badge, Button, Checkbox, ErrorText, MultiPick, Select } from "./ui";

type Skill = { id: number; name: string };

/** Recruiter side: a rejection needs a reason, and "missing skills" needs the skills. Used for one person or several. */
export function RejectForm({ count = 1, jobSkills, afterInterview, busy, error, onSubmit, onCancel }: {
  count?: number; jobSkills: Skill[]; afterInterview: boolean; busy: boolean; error: ApiError | null;
  onSubmit: (body: { reason: string; skillIds: number[] }) => void; onCancel: () => void;
}) {
  const tax = useTaxonomy();
  const [reason, setReason] = useState<RejectionReason | "">("");
  const [skillIds, setSkillIds] = useState<number[]>([]);
  const needsSkills = reason === "missing_skills";
  const reasons = REJECTION_REASONS.filter((r) => r !== "interview" || afterInterview);
  // The selection behind the form can change while it is open, so a reason that no longer applies is not sent.
  const ready = !!reason && reasons.includes(reason) && (!needsSkills || skillIds.length > 0);
  const full = skillIds.length >= LIMITS.rejectionSkillsMax;
  return (
    <div className="mt-3 space-y-3 rounded-md border border-line bg-canvas p-4">
      <Select label={count > 1 ? `Why are you rejecting these ${count} people?` : "Why are you rejecting this application?"} value={reason} placeholder="Choose a reason"
        onChange={(e) => setReason(e.target.value as RejectionReason | "")} options={reasons.map((r) => ({ value: r, label: LABELS.rejectionReason[r] }))} />
      {needsSkills && (jobSkills.length ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Which skills were missing?</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {jobSkills.map((s) => (
              <Checkbox key={s.id} label={s.name} checked={skillIds.includes(s.id)} disabled={full && !skillIds.includes(s.id)}
                onChange={(e) => setSkillIds(e.target.checked ? [...skillIds, s.id] : skillIds.filter((x) => x !== s.id))} />
            ))}
          </div>
          <p className="text-xs text-muted">These are the skills on the job. Choose up to {LIMITS.rejectionSkillsMax}.</p>
        </fieldset>
      ) : (
        <MultiPick label="Which skills were missing?" items={tax?.skills ?? []} value={skillIds} onChange={setSkillIds} max={LIMITS.rejectionSkillsMax} hint="Cohort suggests a matching course when there is one" />
      ))}
      {reason && <p className="text-sm text-muted">{count > 1 ? "Each applicant" : "The applicant"} will read: “{REJECTION_REASON_MESSAGES[reason]}”</p>}
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button size="sm" variant="danger" busy={busy} disabled={!ready} onClick={() => onSubmit({ reason, skillIds: needsSkills ? skillIds : [] })}>{count > 1 ? `Reject ${count} applicants` : "Reject application"}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/** Applicant side: why, which skills, and courses that teach them. Nothing for older rejections without a reason. */
export function RejectionNote({ rejection }: { rejection: any }) {
  if (!rejection) return null;
  return (
    <div className="mt-3 space-y-2 rounded-md border border-line bg-canvas p-3 text-sm">
      <p><b>Reason:</b> {REJECTION_REASON_MESSAGES[rejection.reason as RejectionReason]}</p>
      {rejection.skills.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span>Skills to work on:</span>{rejection.skills.map((s: Skill) => <Badge key={s.id}>{s.name}</Badge>)}</div>}
      {(rejection.courses ?? []).map((c: any) => (
        <p key={c.id} className="flex flex-wrap items-center gap-1.5">
          <span>Learn {c.skills.join(" and ")}:</span>
          <Link href={`/courses/${c.id}`} className="font-medium text-brand-700 underline">{c.title}</Link>
          <Badge tone={c.priceInr === 0 ? "good" : "info"}>{priceText(c)}</Badge>
        </p>
      ))}
    </div>
  );
}
