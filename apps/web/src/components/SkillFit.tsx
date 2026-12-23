"use client";
import Link from "next/link";
import { LIMITS } from "@connect/shared";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { Badge, ErrorText } from "./ui";

interface Fit { matched: { id: number; name: string }[]; missing: { id: number; name: string }[] }

/** "How well do I fit?" on a job page (23 Dec): the job's skills, split into the member's own and the missing ones. */
export function SkillFitPanel({ fit, readFromAd, onChange }: { fit: Fit; readFromAd: boolean; onChange: () => void }) {
  const { me, refresh } = useSession();
  const { busy, error, run } = useAction();
  const total = fit.matched.length + fit.missing.length;
  const mySkills = me?.profile.skills.length ?? 0;
  const add = (id: number) => run(async () => { await api(`/me/skills/${id}`, { method: "PUT" }); onChange(); refresh(); });
  return (
    <section aria-labelledby="fit-title" className="mt-4 rounded-md border border-brand-100 bg-brand-50 p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="fit-title" className="font-semibold text-brand-800">How well do I fit?</h2>
        <p className="font-medium">{fit.matched.length} of {total} skills match</p>
      </div>
      <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-brand-100">
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${(fit.matched.length / total) * 100}%` }} />
      </div>
      {fit.matched.length > 0 && (
        <div className="mt-3">
          <h3 className="text-xs font-medium text-muted">On your profile</h3>
          <ul className="mt-1 flex flex-wrap gap-1">{fit.matched.map((s) => <li key={s.id}><Badge tone="good">✓ {s.name}</Badge></li>)}</ul>
        </div>
      )}
      {fit.missing.length > 0 && (
        <div className="mt-3">
          <h3 className="text-xs font-medium text-muted">Not on your profile</h3>
          <ul className="mt-1 flex flex-wrap gap-1">
            {fit.missing.map((s) => (
              <li key={s.id}>
                <button type="button" disabled={busy || mySkills >= LIMITS.skillsMax} onClick={() => add(s.id)} aria-label={`Add ${s.name} to my profile`}
                  className="rounded-full border border-dashed border-brand-300 bg-white px-2 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50">
                  + {s.name}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            {mySkills >= LIMITS.skillsMax
              ? <>Your profile has the maximum of {LIMITS.skillsMax} skills. <Link href="/me?edit=1" className="underline">Edit your skills</Link></>
              : "Have one of these? Tap it to add it to your profile."}
          </p>
        </div>
      )}
      <ErrorText error={error} />
      <p className="mt-2 text-xs text-muted">Only you see this, and you can apply whatever it says.{readFromAd && " We picked these skills out of the job ad, so read the full description too."}</p>
    </section>
  );
}

/** The short version for job lists. Hidden until the profile has skills, when every job would say 0. */
export function SkillFitBadge({ fit }: { fit: Fit | null }) {
  const { me } = useSession();
  if (!fit || !me?.profile.skills.length) return null;
  return <Badge tone={fit.matched.length ? "good" : "neutral"}>{fit.matched.length} of {fit.matched.length + fit.missing.length} skills match</Badge>;
}

/** Asks members with no skills to add some, once above a job list. */
export function AddSkillsPrompt() {
  const { me } = useSession();
  if (!me || isStaff(me) || me.profile.skills.length) return null;
  return <p className="text-sm"><Link href="/me?edit=1" className="font-medium text-brand-700 underline">Add your skills</Link> to see how well you fit each job.</p>;
}
