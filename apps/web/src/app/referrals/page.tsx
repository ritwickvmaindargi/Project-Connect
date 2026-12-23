"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LIMITS } from "@connect/shared";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorText, Loading, PageHeader, Tabs, TextArea } from "@/components/ui";
import { ListedReferralActions, ReferralStatus, WithdrawAsk } from "@/components/referrals";

/** Referrals (23 Dec): my requests, and people asking me to refer them where I work. */
export default function ReferralsPage() {
  const { me, loading } = useSession();
  const { data, error, reload } = useApi<any>(me ? "/me/referrals" : null);
  const [tab, setTab] = useState("mine");
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "for-me") setTab("for-me"); }, []);
  if (!me) return loading ? <Loading /> : <Alert>Please <Link href="/login?next=/referrals" className="underline">log in</Link> to see your referrals.</Alert>;
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <Loading />;
  return (
    <div>
      <PageHeader title="Referrals" subtitle={<>Ask someone you follow to refer you where they work. The company has verified that they work there. <Link href="/jobs" className="underline">Back to jobs</Link></>} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: "mine", label: `My requests (${data.mine.length})` },
        { id: "for-me", label: <>Asked of me {data.requestsToMe.length > 0 && <Badge tone="warn">{data.requestsToMe.length}</Badge>}</> },
      ]} />
      {tab === "mine" ? <Mine items={data.mine} reload={reload} /> : (
        <div className="space-y-6">
          <Card title="Waiting for your reply">
            {!data.requestsToMe.length && <Empty>Nobody is waiting for a reply.</Empty>}
            <ul className="divide-y divide-line">{data.requestsToMe.map((r: any) => <Request key={r.id} r={r} reload={reload} />)}</ul>
          </Card>
          {data.referredByMe.length > 0 && (
            <Card title="People you agreed to refer">
              <ul className="divide-y divide-line">
                {data.referredByMe.map((r: any) => (
                  <li key={r.id} className="py-3 text-sm">
                    <Link href={`/people/${r.person.id}`} className="font-medium underline">{r.person.name}</Link> for <Link href={`/jobs/${r.job.id}`} className="underline">{r.job.title}</Link> at {r.company.name} <span className="text-muted">· {fmtDate(r.answeredAt)}</span>
                    {r.job.listed && <> · <Link href={`/messages/${r.person.id}`} className="underline">Message</Link></>}
                    {r.note && <p className="mt-1 whitespace-pre-line text-muted">“{r.note}”</p>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">You will be told if someone you referred is hired through Cohort. Their other results stay private.</p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Mine({ items, reload }: { items: any[]; reload: () => void }) {
  return (
    <Card>
      <ul className="divide-y divide-line">
        {items.map((r) => (
          <li key={r.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><Link href={`/jobs/${r.job.id}`} className="font-medium underline">{r.job.title}</Link> <span className="text-muted">· {r.company.name} · asked <Link href={`/people/${r.referrer.id}`} className="underline">{r.referrer.name}</Link> on {fmtDate(r.createdAt)}</span></span>
              <ReferralStatus status={r.status} />
            </div>
            {r.status === "pending" && <WithdrawAsk id={r.id} onDone={reload} />}
            {r.status === "accepted" && r.note && <p className="mt-1 whitespace-pre-line text-muted">“{r.note}”</p>}
            {r.status === "accepted" && r.job.listed && <ListedReferralActions r={r} onChange={reload} />}
            {r.status === "accepted" && !r.job.listed && !r.usedInApplication && r.job.status === "open" && <p className="mt-1"><Link href={`/jobs/${r.job.id}`} className="font-medium text-brand-700 underline">Apply now</Link></p>}
          </li>
        ))}
        {!items.length && <Empty>No requests yet. Open a job, and if someone you follow works there you can ask them. <Link href="/jobs" className="underline">Find jobs</Link></Empty>}
      </ul>
    </Card>
  );
}

function Request({ r, reload }: { r: any; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  const first = r.person.name.split(" ")[0];
  const answer = (accept: boolean) => run(async () => { await api(`/referrals/${r.id}/answer`, { body: { accept, note: accept ? note.trim() || null : null } }); reload(); });
  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <Avatar src={r.person.avatarUrl} name={r.person.name} size={40} />
          <div>
            <Link href={`/people/${r.person.id}`} className="font-medium underline">{r.person.name}</Link>
            {r.person.headline && <div className="text-xs text-muted">{r.person.headline}</div>}
            <div className="mt-1 text-sm">For <Link href={`/jobs/${r.job.id}`} className="underline">{r.job.title}</Link> at {r.company.name}</div>
            <div className="text-xs text-muted">Asked {fmtDate(r.createdAt)} · reply by {fmtDate(r.expiresAt)}</div>
          </div>
        </div>
        {!open && <div className="flex gap-2">
          <Button size="sm" onClick={() => setOpen(true)}>Refer {first}</Button>
          <Button size="sm" variant="ghost" busy={busy} onClick={() => answer(false)}>Decline</Button>
        </div>}
      </div>
      {r.message && <p className="whitespace-pre-line rounded-md bg-canvas px-3 py-2 text-sm italic">“{r.message}”</p>}
      {open && (
        <div className="space-y-3 rounded-md border border-line bg-canvas p-4">
          <p className="text-sm">{r.job.listed
            ? <>This job takes applications on the employer&apos;s own site, so you refer {first} through your company&apos;s usual process. You will follow {first} back so you can message each other.</>
            : <>{first} still applies. The recruiter then sees that you referred them, with your note.</>}</p>
          <TextArea label="Your note (optional)" rows={3} value={note} maxLength={LIMITS.referralNoteMax} onChange={(e) => setNote(e.target.value)}
            placeholder={`e.g. I worked with ${first} for 2 years`} hint={r.job.listed ? `${first} sees this.` : `${first} and the recruiters see this.`} />
          <div className="flex gap-2">
            <Button size="sm" busy={busy} onClick={() => answer(true)}>Agree to refer</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
      <ErrorText error={error} />
      {!open && <p className="text-xs text-muted">If you decline, {first} is only told that you are not available.</p>}
    </li>
  );
}
