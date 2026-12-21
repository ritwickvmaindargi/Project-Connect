"use client";
import Link from "next/link";
import { useState } from "react";
import { LIMITS } from "@connect/shared";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Alert, Avatar, Button, Card, Empty, ErrorText, Loading, PageHeader, TextArea, VerifiedBadge } from "@/components/ui";
import { InviteStatus } from "@/components/talent";
import { AgeConfirm } from "@/components/AgeConfirm";
import { useSession } from "@/lib/session";

/** Find candidates (19 Dec): interview invitations companies sent me, because I am Open to work. */
export default function MyInvites() {
  const { data, error, reload } = useApi<any[]>("/me/invites");
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <Loading />;
  return (
    <div>
      <PageHeader title="Interview invites" subtitle={<>Recruiters can invite you because you turned on Open to work. Your email and phone are shared only with companies whose invitation you accept. <Link href="/jobs" className="underline">Back to jobs</Link></>} />
      <div className="space-y-3">
        {data.map((i) => <InviteCard key={i.id} i={i} onDone={reload} />)}
        {!data.length && <Card><Empty>No invitations yet. Keep <Link href="/me?edit=1" className="underline">Open to work</Link> on, with your preferred roles and locations, so recruiters can find you.</Empty></Card>}
      </div>
    </div>
  );
}

function InviteCard({ i, onDone }: { i: any; onDone: () => void }) {
  const [reply, setReply] = useState("");
  const { me } = useSession();
  const { busy, error, run } = useAction();
  const answer = (accept: boolean) => run(async () => { await api(`/me/invites/${i.id}/answer`, { body: { accept, reply: reply || null } }); onDone(); });
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Avatar src={i.company.logoUrl} name={i.company.name} size={44} square />
          <div>
            <div className="flex flex-wrap items-center gap-2"><Link href={`/companies/${i.company.id}`} className="text-lg font-semibold text-brand-700 hover:underline">{i.company.name}</Link> <VerifiedBadge verified={i.company.verified} /></div>
            <p className="text-sm text-muted">{i.invitedBy ? `${i.invitedBy} invited you` : "Invited you"} for an interview{i.job ? <> for <Link href={`/jobs/${i.job.id}`} className="underline">{i.job.title}</Link></> : ""} · {fmtDate(i.sentAt)}</p>
          </div>
        </div>
        <InviteStatus status={i.status} />
      </div>
      <p className="mt-3 whitespace-pre-wrap rounded-md bg-canvas p-3 text-sm">{i.message}</p>
      {i.reply && <p className="mt-2 text-sm text-muted">Your reply: “{i.reply}”</p>}
      {i.status === "accepted" && <Alert tone="good">You accepted. {i.company.name} can now see your email and phone and will contact you.{i.job?.open ? <> You can also <Link href={`/jobs/${i.job.id}`} className="underline">apply to the job</Link>.</> : ""}</Alert>}
      {i.status === "pending" && (
        <div className="mt-3 space-y-2">
          <TextArea label="Reply (optional)" rows={2} maxLength={LIMITS.inviteReplyMax} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="For example, times that suit you" />
          <ErrorText error={error} />
          {me && !me.account.adultConfirmed && <AgeConfirm why="Interviews are for people 18 or over." />}
          <div className="flex flex-wrap items-center gap-2">
            <Button busy={busy} disabled={!!me && !me.account.adultConfirmed} onClick={() => answer(true)}>Accept and share my contact details</Button>
            <Button variant="secondary" disabled={busy} onClick={() => answer(false)}>No thanks</Button>
            <span className="text-xs text-muted">Reply by {fmtDate(i.expiresAt)}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
