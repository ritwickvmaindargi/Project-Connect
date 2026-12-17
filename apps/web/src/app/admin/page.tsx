"use client";
import { industryLabel, industryOptions } from "@/lib/taxonomy";
import Link from "next/link";
import { useState } from "react";
import { api, qs } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Badge, Button, Card, Empty, ErrorText, Loading, PageHeader, Select, Tabs, TextInput } from "@/components/ui";

function Reports() {
  const [status, setStatus] = useState("open");
  const { data, reload } = useApi<any[]>(`/admin/reports?status=${status}`);
  const { busy, error, run } = useAction();
  const [note, setNote] = useState<Record<string, string>>({});
  const link = (r: any) => r.targetType === "user" ? `/people/${r.targetId}` : r.targetType === "company" ? `/companies/${r.targetId}` : r.targetType === "job" ? `/jobs/${r.targetId}` : r.postId ? `/posts/${r.postId}` : "#";
  const resolve = (r: any, outcome: string, suspendTarget = false) => run(async () => { await api(`/admin/reports/${r.id}/resolve`, { body: { outcome, suspendTarget, note: note[r.id] || null } }); reload(); });
  return (
    <Card title="Reports" actions={<Select label="" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "open", label: "Open" }, { value: "actioned", label: "Actioned" }, { value: "dismissed", label: "Dismissed" }]} />}>
      <ErrorText error={error} />
      <ul className="divide-y divide-line">
        {(data ?? []).map((r) => (
          <li key={r.id} className="space-y-2 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={r.kind === "impersonation" ? "bad" : "warn"}>{r.kind}</Badge> <b>{r.reason}</b> · {r.targetType}: <Link href={link(r)} className="underline">{r.targetName ?? r.targetId}</Link>
              <span className="text-muted">· by {r.reporter.name} · {r.ageHours}h ago</span> {r.overdue && r.status === "open" && <Badge tone="bad">Over 48h</Badge>}
            </div>
            {r.details && <p className="text-muted">{r.details}</p>}
            {r.status === "open" && (
              <div className="flex flex-wrap items-end gap-2">
                <TextInput label="Note" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                <Button size="sm" variant="secondary" busy={busy} onClick={() => resolve(r, "dismissed")}>Dismiss</Button>
                <Button size="sm" variant="secondary" busy={busy} onClick={() => resolve(r, "actioned")}>Actioned (no suspension)</Button>
                <Button size="sm" variant="danger" busy={busy} onClick={() => resolve(r, "actioned", true)}>{r.targetType === "job" ? "Remove job" : r.targetType === "post" ? "Remove post" : r.targetType === "comment" ? "Remove comment" : "Suspend target"}</Button>
              </div>
            )}
          </li>
        ))}
        {data && !data.length && <Empty>Queue is empty.</Empty>}
      </ul>
    </Card>
  );
}

/** Posts readers flagged as not about their topic (Q4). */
function OffTopic() {
  const { data, reload } = useApi<any[]>("/admin/off-topic");
  const { busy, error, run } = useAction();
  const decide = (id: string, keep: boolean) => run(async () => { await api(`/admin/posts/${id}/off-topic`, { body: { keep } }); reload(); });
  return (
    <Card title="Flagged as off-topic">
      <p className="mb-2 text-sm text-muted">These posts were flagged by readers as not matching their topic, so they no longer show when people browse that topic. Keep a post to put it back.</p>
      <ErrorText error={error} />
      <ul className="divide-y divide-line">
        {(data ?? []).map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span className="min-w-0">
              <Badge tone="warn">{p.flags} flags</Badge> <b>{p.topic}</b> · {p.authorName}: <Link href={`/posts/${p.id}`} className="underline">{p.excerpt}</Link>
            </span>
            <span className="flex gap-1">
              <Button size="sm" variant="secondary" busy={busy} onClick={() => decide(p.id, true)}>Keep in topic</Button>
              <Button size="sm" variant="secondary" busy={busy} onClick={() => decide(p.id, false)}>Confirm off-topic</Button>
            </span>
          </li>
        ))}
        {data && !data.length && <Empty>Nothing flagged.</Empty>}
      </ul>
    </Card>
  );
}

function Agencies() {
  const { data, reload } = useApi<any[]>("/admin/agencies");
  const { busy, error, run } = useAction();
  return (
    <Card title="Agencies waiting for review">
      <ErrorText error={error} />
      <ul className="divide-y divide-line">
        {(data ?? []).map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span><Link href={`/companies/${a.id}`} className="font-medium underline">{a.name}</Link> · {a.domain} · {a.sizeBand} · owner {a.ownerName}</span>
            <span className="flex gap-1">
              <Button size="sm" busy={busy} onClick={() => run(async () => { await api(`/admin/companies/${a.id}/review`, { body: { approve: true } }); reload(); })}>Approve</Button>
              <Button size="sm" variant="danger" busy={busy} onClick={() => { const note = prompt("Reason shown to the agency"); if (note) run(async () => { await api(`/admin/companies/${a.id}/review`, { body: { approve: false, note } }); reload(); }); }}>Reject</Button>
            </span>
          </li>
        ))}
        {data && !data.length && <Empty>None waiting.</Empty>}
      </ul>
    </Card>
  );
}

function Accounts({ kind }: { kind: "users" | "companies" }) {
  const [q, setQ] = useState("");
  const { data, reload } = useApi<any[]>(`/admin/${kind}?${qs({ q })}`);
  const { busy, error, run } = useAction();
  const { me } = useSession();
  const suspend = (id: string, suspended: boolean) => {
    const reason = prompt(suspended ? "Reason for suspension" : "Reason for restoring");
    if (reason) run(async () => { await api(`/admin/${kind}/${id}/suspend`, { body: { suspended, reason } }); reload(); });
  };
  return (
    <Card title={kind === "users" ? "Users" : "Companies"}>
      <TextInput label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorText error={error} />
      <ul className="mt-3 divide-y divide-line">
        {(data ?? []).map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              <Link href={kind === "users" ? `/people/${x.id}` : `/companies/${x.id}`} className="underline">{x.name}</Link> · {kind === "users" ? x.email : x.domain}
              {" "}<Badge tone={x.status === "active" ? "good" : "bad"}>{x.status}</Badge>{kind === "users" && x.platformRole !== "user" && <Badge tone="info">{x.platformRole}</Badge>}
              {kind === "companies" && <Badge>{x.verificationStatus}</Badge>}
            </span>
            <span className="flex gap-1">
              {kind === "users" && me?.account.platformRole === "admin" && x.id !== me.account.id && (
                <select aria-label="Platform role" className="rounded-md border border-line px-2 py-1" value={x.platformRole} onChange={(e) => run(async () => { await api(`/admin/users/${x.id}/platform-role`, { method: "PUT", body: { role: e.target.value } }); reload(); })}>
                  <option value="user">User</option><option value="moderator">Moderator</option><option value="admin">Admin</option>
                </select>
              )}
              {x.status !== "deleted" && <Button size="sm" variant={x.status === "active" ? "danger" : "secondary"} busy={busy} onClick={() => suspend(x.id, x.status === "active")}>{x.status === "active" ? "Suspend" : "Restore"}</Button>}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Taxonomy() {
  const { data, reload } = useApi<any>("/taxonomy?all=true");
  const [kind, setKind] = useState("roles");
  const [f, setF] = useState({ name: "", industry: "it", issuer: "", country: "IN" });
  const { busy, error, run } = useAction();
  if (!data) return <Loading />;
  return (
    <Card title="Lists">
      <Tabs tabs={["roles", "skills", "topics", "locations", "certifications"].map((k) => ({ id: k, label: k[0].toUpperCase() + k.slice(1) }))} value={kind} onChange={setKind} />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <TextInput label="New item" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        {kind === "locations" && <TextInput label="Country code" value={f.country} maxLength={2} onChange={(e) => setF({ ...f, country: e.target.value.toUpperCase() })} hint="e.g. IN, AE, GB" />}
        {kind === "certifications" && <TextInput label="Issuer" value={f.issuer} onChange={(e) => setF({ ...f, issuer: e.target.value })} />}
        {kind !== "locations" && <Select label="Industry" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} options={[...industryOptions, ...(kind !== "roles" && kind !== "topics" ? [{ value: "", label: "Both" }] : [])]} />}
        <Button busy={busy} onClick={() => run(async () => { await api(`/admin/taxonomy/${kind}`, { body: { name: f.name, ...(kind !== "locations" ? { industry: f.industry || null } : { country: f.country }), ...(kind === "certifications" ? { issuer: f.issuer } : {}) } }); setF({ ...f, name: "", issuer: "" }); reload(); })}>Add</Button>
      </div>
      <ErrorText error={error} />
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {data[kind].map((x: any) => (
          <li key={x.id} className="flex items-center justify-between rounded px-2 py-1 hover:bg-canvas">
            <span className={x.active ? "" : "text-muted line-through"}>{x.name} {x.issuer && <span className="text-xs text-muted">· {x.issuer}</span>} {x.industry && <span className="text-xs text-muted">({industryLabel(x.industry)})</span>} {kind === "locations" && x.country && <span className="text-xs text-muted">({x.country})</span>}</span>
            <Button size="sm" variant="ghost" onClick={() => run(async () => { await api(`/admin/taxonomy/${kind}/${x.id}`, { method: "PATCH", body: { active: !x.active } }); reload(); })}>{x.active ? "Deactivate" : "Activate"}</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Audit() {
  const { data } = useApi<any[]>("/admin/audit?adminOnly=true");
  return (
    <Card title="Admin audit log">
      <ul className="divide-y divide-line text-sm">
        {(data ?? []).map((a) => <li key={a.id} className="py-2"><b>{a.action}</b> on {a.targetType} {a.targetId.slice(0, 8)} by {a.actorName ?? "system"} · {new Date(a.at).toLocaleString("en-IN")}</li>)}
        {data && !data.length && <Empty>No admin actions yet.</Empty>}
      </ul>
    </Card>
  );
}

export default function Admin() {
  const { me, loading } = useSession();
  const [tab, setTab] = useState("reports");
  if (loading) return <Loading />;
  if (!me || me.account.platformRole === "user") return <Alert tone="bad">Platform staff only.</Alert>;
  const isAdmin = me.account.platformRole === "admin";
  const tabs = [{ id: "reports", label: "Reports" }, { id: "offtopic", label: "Off-topic" }, { id: "agencies", label: "Agency review" }, { id: "users", label: "Users" }, { id: "companies", label: "Companies" },
    ...(isAdmin ? [{ id: "lists", label: "Lists" }, { id: "audit", label: "Audit log" }] : [])];
  return (
    <div>
      <PageHeader title="Admin console" subtitle={isAdmin ? "Platform Admin" : "Moderator"} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === "reports" && <Reports />}
      {tab === "offtopic" && <OffTopic />}
      {tab === "agencies" && <Agencies />}
      {tab === "users" && <Accounts kind="users" />}
      {tab === "companies" && <Accounts kind="companies" />}
      {tab === "lists" && isAdmin && <Taxonomy />}
      {tab === "audit" && isAdmin && <Audit />}
    </div>
  );
}
