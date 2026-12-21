"use client";
import Link from "next/link";
import { useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Avatar, Button, Card, Empty, ErrorText, Loading, PageHeader } from "@/components/ui";
import { FollowButton } from "@/components/ReportButton";
import { inviteMessage, useInviteUrl } from "@/components/invite";

interface InviteData {
  code: string;
  joined: number;
  people: { id: string; name: string; headline: string | null; avatarUrl: string | null; joinedAt: string; followingBack: boolean }[];
}

/** Invite a friend (21 Dec): one personal link to copy or share; shows who joined from it. */
export default function InvitePage() {
  const { me } = useSession();
  const { data, setData, error, reload } = useApi<InviteData>(me ? "/me/invite-link" : null);
  const url = useInviteUrl(data?.code);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const reset = useAction();
  if (!me) return <Alert>Please <Link href="/login?next=/invite" className="underline">log in</Link> to invite friends.</Alert>;
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <Loading />;
  const msg = inviteMessage(url);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); } catch { /* the link is still selectable in the box */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  const share = async () => { try { await navigator.share({ title: "Join me on Connect", text: msg }); } catch { /* cancelled */ } };
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const shareLinks = [
    { label: "WhatsApp", href: `https://wa.me/?text=${encodeURIComponent(msg)}` },
    { label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}` },
    { label: "X", href: `https://x.com/intent/post?text=${encodeURIComponent(msg)}` },
    { label: "Email", href: `mailto:?subject=${encodeURIComponent("Join me on Connect")}&body=${encodeURIComponent(msg)}` },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Invite a friend" subtitle="Share your personal link with colleagues and classmates. Anyone who joins with it follows you, and you get a notification so you can follow them back." />
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          <Card title="Your invite link">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input readOnly value={url} aria-label="Your invite link" onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md border border-line bg-brand-50/40 px-3 py-2 font-mono text-sm text-brand-800" />
              <Button onClick={copy} className="shrink-0">{copied ? "✓ Copied" : "Copy link"}</Button>
            </div>
            <p className="mt-4 mb-2 text-sm font-medium">Share on</p>
            <div className="flex flex-wrap gap-2">
              {shareLinks.map((s) => (
                <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="rounded-md border border-brand-200 bg-white px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50">{s.label}</a>
              ))}
              {canShare && <Button variant="secondary" size="sm" onClick={share}>More…</Button>}
            </div>
            <p className="mt-4 text-xs text-muted">Connect does not send invite emails for you. The Email button opens your own mail app with the message filled in.</p>
          </Card>
          <Card title={`People who joined (${data.joined})`}>
            {data.people.length ? (
              <ul className="divide-y divide-line">
                {data.people.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2">
                    <Avatar src={p.avatarUrl} name={p.name} size={36} />
                    <div className="min-w-0 flex-1 text-sm">
                      <Link href={`/people/${p.id}`} className="block truncate font-medium hover:underline">{p.name}</Link>
                      <span className="block truncate text-xs text-muted">{p.headline ? `${p.headline} · ` : ""}joined {fmtDate(p.joinedAt)}</span>
                    </div>
                    {p.followingBack ? <span className="text-xs text-muted">Following</span> : <FollowButton targetType="user" targetId={p.id} following={false} onChange={reload} />}
                  </li>
                ))}
              </ul>
            ) : <Empty>Nobody has joined from your link yet. Share it above.</Empty>}
          </Card>
        </div>
        <aside className="space-y-4">
          <Card title="How it works">
            <ol className="list-decimal space-y-1.5 pl-4 text-sm text-muted">
              <li>Your friend opens your link and sees that you invited them.</li>
              <li>They sign up as a working professional, fresher or student.</li>
              <li>They follow you straight away, and you get a notification.</li>
              <li>Follow them back from here or from the notification.</li>
            </ol>
            <p className="mt-3 text-xs text-muted">Your link can be used any number of times.</p>
          </Card>
          <Card title="Turn off this link">
            <p className="text-sm text-muted">Shared it somewhere by mistake? Make a new link. The old one stops working; people who already joined stay counted.</p>
            {confirmReset ? (
              <div className="mt-3 flex gap-2">
                <Button variant="danger" size="sm" busy={reset.busy} onClick={() => reset.run(async () => { setData(await api<InviteData>("/me/invite-link/reset", { method: "POST" })); setConfirmReset(false); })}>Yes, make a new link</Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmReset(false)}>Cancel</Button>
              </div>
            ) : <Button variant="secondary" size="sm" className="mt-3" onClick={() => setConfirmReset(true)}>Make a new link</Button>}
            <ErrorText error={reset.error} />
          </Card>
        </aside>
      </div>
    </div>
  );
}
