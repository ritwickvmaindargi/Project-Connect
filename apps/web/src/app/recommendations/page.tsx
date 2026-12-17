"use client";
import Link from "next/link";
import { useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorText, Loading, PageHeader, Tabs, TextInput } from "@/components/ui";
import { AskRecommendation, RecommendationItem, WriteRecommendation } from "@/components/recommendations";

/**
 * Recommendations between colleagues (17 Dec): what I received (choose up to 4 to highlight on my profile),
 * what I gave, requests waiting for me, and asking colleagues from my work history.
 */
export default function RecommendationsPage() {
  const { me } = useSession();
  const { data, error, reload } = useApi<any>(me ? "/me/recommendations" : null);
  const [tab, setTab] = useState("received");
  if (!me) return <Alert>Please <Link href="/login" className="underline">log in</Link> to see your recommendations.</Alert>;
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <Loading />;
  const highlighted = data.received.filter((r: any) => r.highlighted).length;
  return (
    <div className="space-y-4">
      <PageHeader title="Recommendations" subtitle="Recommendations are exchanged only between people who worked at the same company at the same time, with verified jobs." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: "received", label: `Received (${data.received.length})` },
        { id: "requests", label: <>Requests to me {data.requestsToMe.length > 0 && <Badge tone="warn">{data.requestsToMe.length}</Badge>}</> },
        { id: "given", label: `Given (${data.given.length})` },
        { id: "ask", label: "Ask a colleague" },
      ]} />
      {tab === "received" && <Received data={data} highlighted={highlighted} reload={reload} />}
      {tab === "requests" && <Requests data={data} reload={reload} />}
      {tab === "given" && <Given data={data} reload={reload} />}
      {tab === "ask" && <Ask data={data} reload={reload} />}
    </div>
  );
}

function Received({ data, highlighted, reload }: { data: any; highlighted: number; reload: () => void }) {
  const { busy, error, run } = useAction();
  const display = (id: string, body: { highlighted?: boolean; hidden?: boolean }) => run(async () => { await api(`/recommendations/${id}/display`, { method: "PUT", body }); reload(); });
  return (
    <Card title="Recommendations you received">
      <p className="text-sm text-muted">
        Highlight up to {data.maxHighlighted} to show at the top of your profile. You have highlighted <b>{highlighted} of {data.maxHighlighted}</b>.
        Others appear under the Recommendations tab on your profile, unless you hide them.
      </p>
      <ErrorText error={error} />
      {!data.received.length ? <Empty>No recommendations yet. Ask a colleague from your work history for one.</Empty> : (
        <div className="divide-y divide-line">
          {data.received.map((r: any) => (
            <RecommendationItem key={r.id} rec={r} actions={<>
              {!r.hidden && (r.highlighted
                ? <Button size="sm" variant="secondary" busy={busy} onClick={() => display(r.id, { highlighted: false })}>Remove highlight</Button>
                : <Button size="sm" busy={busy} disabled={highlighted >= data.maxHighlighted} title={highlighted >= data.maxHighlighted ? `You can highlight up to ${data.maxHighlighted}` : undefined}
                    onClick={() => display(r.id, { highlighted: true })}>★ Highlight on profile</Button>)}
              <Button size="sm" variant="ghost" busy={busy} onClick={() => display(r.id, { hidden: !r.hidden })}>{r.hidden ? "Show on profile" : "Hide"}</Button>
            </>} />
          ))}
        </div>
      )}
    </Card>
  );
}

function Requests({ data, reload }: { data: any; reload: () => void }) {
  const [writing, setWriting] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const { busy, run } = useAction();
  return (
    <Card title="Colleagues asking you for a recommendation">
      {done && <Alert tone="good">{done}</Alert>}
      {!data.requestsToMe.length ? <Empty>No requests waiting for you.</Empty> : (
        <ul className="divide-y divide-line">
          {data.requestsToMe.map((q: any) => (
            <li key={q.id} className="space-y-3 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link href={`/people/${q.userId}`} className="flex items-start gap-3">
                  <Avatar src={q.avatarUrl} name={q.name} size={40} />
                  <span><span className="block font-medium">{q.name}</span>
                    <span className="block text-xs text-muted">For your time together at {q.companyName} · asked {fmtDate(q.createdAt)}</span></span>
                </Link>
                {writing !== q.id && <div className="flex gap-2">
                  <Button size="sm" onClick={() => setWriting(q.id)}>Write recommendation</Button>
                  <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api(`/recommendations/requests/${q.id}/decline`, { method: "POST" }); reload(); })}>Decline</Button>
                </div>}
              </div>
              {q.message && <p className="rounded-md bg-canvas px-3 py-2 text-sm italic">“{q.message}”</p>}
              {writing === q.id && <WriteRecommendation recipientId={q.userId} name={q.name} companies={[{ id: q.companyId, name: q.companyName }]} requestId={q.id}
                onCancel={() => setWriting(null)} onDone={() => { setWriting(null); setDone(`Recommendation sent to ${q.name}.`); reload(); }} />}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted">Declining is quiet: the person is not notified.</p>
    </Card>
  );
}

function Given({ data, reload }: { data: any; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <Card title="Recommendations you wrote">
      <ErrorText error={error} />
      {!data.given.length ? <Empty>You have not written any recommendations yet.</Empty> : (
        <div className="divide-y divide-line">
          {data.given.map((r: any) => editing === r.id
            ? <div key={r.id} className="py-4"><WriteRecommendation recipientId={r.recipient.id} name={r.recipient.name} companies={[r.company]} existing={r}
                onCancel={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} /></div>
            : <RecommendationItem key={r.id} rec={r} person="recipient" actions={<>
                <Button size="sm" variant="secondary" onClick={() => setEditing(r.id)}>Edit</Button>
                <Button size="sm" variant="danger" busy={busy} onClick={() => run(async () => { await api(`/recommendations/${r.id}`, { method: "DELETE" }); reload(); })}>Delete</Button>
              </>} />)}
        </div>
      )}
    </Card>
  );
}

function Ask({ data, reload }: { data: any; reload: () => void }) {
  const [q, setQ] = useState("");
  const { data: people, reload: reloadPeople } = useApi<any[]>(`/me/recommendation-colleagues${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const [open, setOpen] = useState<{ id: string; kind: "ask" | "write" } | null>(null);
  const [done, setDone] = useState("");
  const { busy, run } = useAction();
  const refresh = (msg: string) => { setOpen(null); setDone(msg); reload(); reloadPeople(); };
  return (
    <div className="space-y-4">
      <Card title="People you worked with">
        <p className="mb-3 text-sm text-muted">Everyone who had a verified job at the same company as you, at the same time.</p>
        <TextInput label="Search by name" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name" />
        {done && <div className="mt-3"><Alert tone="good">{done}</Alert></div>}
        {!people ? <Loading /> : !people.length ? <Empty>{q ? "Nobody by that name." : "Nobody yet. Recommendations open up once you and a colleague both have verified jobs at the same company."}</Empty> : (
          <ul className="mt-3 divide-y divide-line">
            {people.map((x) => (
              <li key={x.id} className="space-y-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/people/${x.id}`} className="flex items-center gap-3">
                    <Avatar src={x.avatarUrl} name={x.name} size={36} />
                    <span><span className="block font-medium">{x.name}</span>
                      <span className="block text-xs text-muted">{x.companies.map((c: any) => c.name).join(", ")}{x.headline && ` · ${x.headline}`}</span></span>
                  </Link>
                  <div className="flex flex-wrap items-center gap-2">
                    {x.theyRecommended ? <Badge tone="good">Recommended you</Badge> : x.iAsked ? <Badge>Requested</Badge>
                      : <Button size="sm" variant="secondary" onClick={() => setOpen({ id: x.id, kind: "ask" })}>Ask for a recommendation</Button>}
                    {x.iRecommended ? <Badge tone="good">✓ You recommended</Badge>
                      : <Button size="sm" variant="ghost" onClick={() => setOpen({ id: x.id, kind: "write" })}>{x.theyAsked ? "Write the one they asked for" : "Recommend"}</Button>}
                  </div>
                </div>
                {open?.id === x.id && open?.kind === "ask" && <AskRecommendation userId={x.id} name={x.name} companies={x.companies} onCancel={() => setOpen(null)} onDone={() => refresh(`Request sent to ${x.name}.`)} />}
                {open?.id === x.id && open?.kind === "write" && <WriteRecommendation recipientId={x.id} name={x.name} companies={x.companies}
                  requestId={x.theyAsked ? data.requestsToMe.find((r: any) => r.userId === x.id)?.id : undefined}
                  onCancel={() => setOpen(null)} onDone={() => refresh(`Recommendation sent to ${x.name}.`)} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {data.myRequests.length > 0 && (
        <Card title="Your requests">
          <ul className="divide-y divide-line">
            {data.myRequests.map((r: any) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span><Link href={`/people/${r.userId}`} className="font-medium underline">{r.name}</Link> · {r.companyName} · {fmtDate(r.createdAt)}{" "}
                  {r.status === "declined" ? <Badge>Declined</Badge> : <Badge tone="info">Waiting</Badge>}</span>
                <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api(`/recommendations/requests/${r.id}`, { method: "DELETE" }); reload(); reloadPeople(); })}>
                  {r.status === "declined" ? "Dismiss" : "Withdraw"}</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
