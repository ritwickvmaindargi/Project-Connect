"use client";
import Link from "next/link";
import { useState } from "react";
import { LIMITS } from "@connect/shared";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { isStaff, type Me } from "@/lib/session";
import { Avatar, Badge, Button, Card, ErrorText, TextArea } from "@/components/ui";

/** Referrals from verified colleagues (23 Dec): recruiters see this tag on applicants, applicants on their own application. */
export const ReferredTag = ({ name }: { name?: string }) => <Badge tone="good">✓ Referred{name ? ` by ${name}` : ""}</Badge>;

export function ReferralStatus({ status }: { status: string }) {
  if (status === "accepted") return <Badge tone="good">Agreed to refer you</Badge>;
  if (status === "pending") return <Badge tone="info">Waiting for a reply</Badge>;
  return <Badge>Not available</Badge>;
}

/** Listed jobs: message the referrer, and keep a record once they have referred you. */
export function ListedReferralActions({ r, onChange }: { r: any; onChange: () => void }) {
  const { busy, error, run } = useAction();
  const mark = (referred: boolean) => run(async () => { await api(`/referrals/${r.id}/mark`, { method: "PUT", body: { referred } }); onChange(); });
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link href={`/messages/${r.referrer.id}`} className="font-medium text-brand-700 underline">Message {r.referrer.name.split(" ")[0]}</Link>
        {r.markedReferredAt
          ? <span className="text-muted">✓ You marked this as referred on {fmtDate(r.markedReferredAt)}. <button className="underline" disabled={busy} onClick={() => mark(false)}>Undo</button></span>
          : <Button size="sm" variant="secondary" busy={busy} onClick={() => mark(true)}>Mark as referred</Button>}
      </div>
      <ErrorText error={error} />
    </div>
  );
}

export function WithdrawAsk({ id, onDone }: { id: string; onDone: () => void }) {
  const { busy, error, run } = useAction();
  return <><Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api(`/referrals/${id}`, { method: "DELETE" }); onDone(); })}>Withdraw request</Button><ErrorText error={error} /></>;
}

/** On a job page: people I follow who work there, asking one of them, and how my request stands. */
export function ReferralCard({ job, me }: { job: any; me: Me | null }) {
  const show = !!me && !isStaff(me) && !job.canManage;
  const { data, reload } = useApi<any>(show ? `/jobs/${job.id}/referrals` : null);
  const [asking, setAsking] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const { busy, error, run, setError } = useAction();
  if (!me || !show || !data || (!data.people.length && !data.mine.length)) return null;
  const n = data.people.length;
  const applied = job.myApplications.some((a: any) => ["applied", "viewed", "shortlisted", "interview"].includes(a.status));
  const canApply = me.account.adultConfirmed && me.account.emailVerified && !job.viewerMissingCertifications.length && (job.listedByPlatform || !me.applyReadiness.length);
  return (
    <Card title="Referrals">
      {data.mine.map((r: any) => (
        <div key={r.id} className="mb-3 border-b border-line pb-3 text-sm last:mb-0 last:border-0 last:pb-0">
          <div className="flex flex-wrap items-center gap-2"><Link href={`/people/${r.referrer.id}`} className="font-medium underline">{r.referrer.name}</Link><ReferralStatus status={r.status} /></div>
          {r.status === "pending" && <><p className="mt-1 text-xs text-muted">Asked {fmtDate(r.createdAt)}. You will hear by {fmtDate(r.expiresAt)}, and you can apply without waiting.</p><WithdrawAsk id={r.id} onDone={reload} /></>}
          {r.status === "accepted" && r.note && <p className="mt-1 whitespace-pre-line rounded-md bg-canvas px-3 py-2 italic">“{r.note}”</p>}
          {r.status === "accepted" && !job.listedByPlatform && job.status === "open" && (
            <p className="mt-1 text-xs text-muted">{r.usedInApplication ? "The recruiter sees this on your application." : applied ? null : "Apply for this job and the recruiter will see the referral."}</p>
          )}
          {r.status === "accepted" && job.listedByPlatform && <ListedReferralActions r={r} onChange={reload} />}
        </div>
      ))}
      {data.canAsk && (
        <div className="text-sm">
          <p>{n === 1 ? "1 person you follow works" : `${n} people you follow work`} at {data.company.name}. Their job there is verified by the company.</p>
          {!canApply && <p className="mt-1 text-xs text-muted">You can ask for a referral once you are able to apply for this job.</p>}
          <ul className="mt-2 divide-y divide-line">
            {data.people.map((p: any) => (
              <li key={p.id} className="space-y-2 py-3">
                <div className="flex items-start gap-3">
                  <Avatar src={p.avatarUrl} name={p.name} size={36} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/people/${p.id}`} className="font-medium underline">{p.name}</Link>
                    <div className="text-xs text-muted">{p.title}</div>
                    {canApply && asking !== p.id && <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => { setAsking(p.id); setMessage(""); setError(null); }}>Ask for a referral</Button></div>}
                  </div>
                </div>
                {asking === p.id && (
                  <div className="space-y-2">
                    <TextArea label={`Note to ${p.name.split(" ")[0]} (optional)`} rows={3} value={message} maxLength={LIMITS.referralNoteMax} onChange={(e) => setMessage(e.target.value)}
                      placeholder="How you know each other, and why this job suits you" />
                    <ErrorText error={error} />
                    <div className="flex gap-2">
                      <Button size="sm" busy={busy} onClick={() => run(async () => { await api(`/jobs/${job.id}/referrals`, { body: { referrerId: p.id, message: message.trim() || null } }); setAsking(null); reload(); })}>Send request</Button>
                      <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
