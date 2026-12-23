"use client";
import { industryLabel, industryOptions } from "@/lib/taxonomy";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { AdminCourses } from "./courses/AdminCourses";
import { ListedJobs } from "./ListedJobs";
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
              {kind === "users" && x.platformRole !== "user" ? <b>{x.name}</b> : <Link href={kind === "users" ? `/people/${x.id}` : `/companies/${x.id}`} className="underline">{x.name}</Link>} · {kind === "users" ? x.email : x.domain}
              {" "}<Badge tone={x.status === "active" ? "good" : "bad"}>{x.status}</Badge>{kind === "users" && x.platformRole !== "user" && <Badge tone="info">{x.platformRole}</Badge>}
              {kind === "companies" && <Badge>{x.verificationStatus}</Badge>}
            </span>
            <span className="flex gap-1">
              {kind === "users" && me?.account.platformRole === "admin" && x.id !== me.account.id && (
                <select aria-label="Platform role" className="rounded-md border border-line px-2 py-1" value={x.platformRole} onChange={(e) => run(async () => { await api(`/admin/users/${x.id}/platform-role`, { method: "PUT", body: { role: e.target.value } }); reload(); })}>
                  <option value="user">User</option><option value="moderator">Moderator</option><option value="admin">Admin</option>
                </select>
              )}
              {x.status !== "deleted" && x.id !== me?.account.id && <Button size="sm" variant={x.status === "active" ? "danger" : "secondary"} busy={busy} onClick={() => suspend(x.id, x.status === "active")}>{x.status === "active" ? "Suspend" : "Restore"}</Button>}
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
        {kind !== "locations" && <Select label="Industry" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} options={[...industryOptions, ...(kind !== "roles" && kind !== "topics" ? [{ value: "", label: "All industries" }] : [])]} />}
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


const n = (x: number | undefined) => (x ?? 0).toLocaleString("en-IN");
/** "1 blog", "3 blogs" (plural defaults to word + "s"). */
const pl = (x: number | undefined, word: string, plural = word + "s") => `${n(x)} ${x === 1 ? word : plural}`;

/** One number with its label; clicking it opens the section that holds the detail. */
function Tile({ label, value, sub, onOpen, tone }: { label: string; value: number; sub?: React.ReactNode; onOpen?: () => void; tone?: "warn" }) {
  const body = (
    <>
      <div className="text-xs font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className={tone === "warn" && value > 0 ? "mt-1 text-3xl font-semibold text-accent-700" : "mt-1 text-3xl font-semibold text-brand-800"}>{n(value)}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </>
  );
  const cls = "block w-full rounded-lg border border-line bg-white p-4 text-left shadow-sm";
  return onOpen
    ? <button type="button" onClick={onOpen} className={cls + " transition-colors hover:border-brand-600 hover:bg-brand-50"}>{body}</button>
    : <div className={cls}>{body}</div>;
}

/** 14 days of one count, as thin bars; hover a bar for its day and value. */
function DailyBars({ title, days, field }: { title: string; days: any[]; field: "signups" | "posts" }) {
  const max = Math.max(1, ...days.map((d) => d[field]));
  const total = days.reduce((a, d) => a + d[field], 0);
  const day = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  return (
    <figure className="rounded-lg border border-line bg-white p-4 shadow-sm">
      <figcaption className="flex items-baseline justify-between text-sm"><span className="font-medium">{title}</span><span className="text-muted">{n(total)} in 14 days</span></figcaption>
      <div className="mt-3 flex h-24 items-end gap-[2px]" role="img" aria-label={`${title}: ${days.map((d) => `${day(d.day)} ${d[field]}`).join(", ")}`}>
        {days.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end" title={`${day(d.day)}: ${d[field]}`}>
            <div className="w-full rounded-t-[4px] bg-brand-600 group-hover:bg-brand-700" style={{ height: d[field] ? `${Math.max(4, (d[field] / max) * 100)}%` : "2px", opacity: d[field] ? 1 : 0.25 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted"><span>{day(days[0].day)}</span><span>Today</span></div>
    </figure>
  );
}

function Overview({ open, isAdmin }: { open: (tab: string) => void; isAdmin: boolean }) {
  const { data: s, error } = useApi<any>("/admin/stats");
  if (error) return <ErrorText error={error} />;
  if (!s) return <Loading />;
  const t = s.posts.byType;
  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-2 text-sm font-semibold text-brand-800">Needs attention</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Tile label="Open reports" value={s.moderation.openReports} tone="warn" sub={s.moderation.overdueReports ? `${s.moderation.overdueReports} older than 48 hours` : "None older than 48 hours"} onOpen={() => open("reports")} />
          <Tile label="Flagged off-topic" value={s.moderation.offTopic} tone="warn" sub="Posts readers say are not about their topic" onOpen={() => open("offtopic")} />
          <Tile label="Companies not yet verified" value={s.companies.unverified} sub="Waiting for their domain check" onOpen={() => open("companies")} />
        </div>
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold text-brand-800">Platform</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Members" value={s.people.total} sub={<>{n(s.people.today)} joined today · {n(s.people.new7d)} this week<br />{n(s.people.working)} working · {pl(s.people.fresher, "fresher")} · {pl(s.people.student, "student")}<br />{n(s.people.invited)} joined from invites · {n(s.people.invited7d)} this week{s.people.suspended ? <><br />{n(s.people.suspended)} suspended</> : null}</>} onOpen={() => open("users")} />
          <Tile label="Companies" value={s.companies.total} sub={<>{n(s.companies.verified)} verified · {pl(s.companies.agencies, "agency", "agencies")}<br />{n(s.companies.new7d)} new this week{s.companies.suspended ? ` · ${n(s.companies.suspended)} suspended` : ""}</>} onOpen={() => open("companies")} />
          <Tile label="Posts" value={s.posts.total} sub={<>{n(s.posts.today)} today · {n(s.posts.new7d)} this week<br />{pl(t.diary, "diary", "diaries")} · {pl(t.blog, "blog")} · {pl(t.achievement, "achievement")} · {pl(t.team_photo, "team photo")} · {pl(t.reshare, "reshare")}{s.posts.removed ? <><br />{n(s.posts.removed)} removed by moderators</> : null}</>} />
          <Tile label="Courses" value={s.courses.published} sub={<>published · {pl(s.courses.draft, "draft")}<br />{pl(s.courses.enrolments, "enrolment")} · {pl(s.courses.badges, "valid badge")}</>} onOpen={isAdmin ? () => open("courses") : undefined} />
          <Tile label="Open jobs" value={s.jobs.open} sub={<>{n(s.jobs.new7d)} published this week<br />{pl(s.jobs.draft, "draft")} · {n(s.jobs.closed)} closed<br />{n(s.jobs.listed_open)} listed by us · {n(s.jobs.listed_apply_clicks)} went to apply</>} onOpen={isAdmin ? () => open("jobs") : undefined} />
          <Tile label="Applications" value={s.applications.total} sub={<>{n(s.applications.active)} in progress · {n(s.applications.hired)} hired<br />{n(s.applications.new7d)} this week</>} />
          <Tile label="Verified work history" value={s.employment.verified} sub={`${pl(s.employment.pending, "entry", "entries")} waiting for their company`} />
          <Tile label="Engagement" value={s.comments.total} sub={<>comments ({n(s.comments.new7d)} this week)<br />{pl(s.likes, "like")} · {pl(s.follows, "follow")}</>} />
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-2">
        <DailyBars title="New members per day" days={s.daily} field="signups" />
        <DailyBars title="Posts per day" days={s.daily} field="posts" />
      </section>
      <p className="text-xs text-muted">Members exclude admin and moderator accounts ({n(s.staff.admins)} admin, {n(s.staff.moderators)} moderator). Days follow India time.</p>
    </div>
  );
}

export default function Admin() {
  const { me, loading } = useSession();
  const [tab, setTabState] = useState("overview");
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t) setTabState(t); }, []);
  // Keep the open section in the address bar, so links and the Back button work.
  const setTab = (t: string) => { setTabState(t); window.history.replaceState(null, "", t === "overview" ? "/admin" : `/admin?tab=${t}`); window.scrollTo(0, 0); };
  const counts = useApi<any>(me && me.account.platformRole !== "user" ? "/admin/stats" : null);
  if (loading) return <Loading />;
  // Report emails link here, so someone signed out needs a way in that comes back to the same section.
  if (!me) return <Alert>Please <Link href={`/login?next=${encodeURIComponent(tab === "overview" ? "/admin" : `/admin?tab=${tab}`)}`} className="underline">log in</Link> to open the admin console.</Alert>;
  if (me.account.platformRole === "user") return <Alert tone="bad">Platform staff only.</Alert>;
  const isAdmin = me.account.platformRole === "admin";
  const m = counts.data?.moderation;
  const pill = (x?: number) => (x ? <span className="ml-1 rounded-full bg-accent-100 px-1.5 text-xs font-semibold text-accent-700">{x}</span> : null);
  const tabs = [{ id: "overview", label: "Overview" }, { id: "reports", label: <>Reports{pill(m?.openReports)}</> }, { id: "offtopic", label: <>Off-topic{pill(m?.offTopic)}</> },
    { id: "users", label: "Users" }, { id: "companies", label: "Companies" },
    ...(isAdmin ? [{ id: "jobs", label: "Jobs" }, { id: "courses", label: "Courses" }, { id: "lists", label: "Lists" }, { id: "audit", label: "Audit log" }] : [])];
  const current = tabs.some((t) => t.id === tab) ? tab : "overview";
  return (
    <div>
      <PageHeader title="Admin console" subtitle={isAdmin ? "Platform Admin" : "Moderator"} />
      <Tabs tabs={tabs} value={current} onChange={setTab} />
      {current === "overview" && <Overview open={setTab} isAdmin={isAdmin} />}
      {current === "reports" && <Reports />}
      {current === "offtopic" && <OffTopic />}
      {current === "users" && <Accounts kind="users" />}
      {current === "companies" && <Accounts kind="companies" />}
      {current === "jobs" && isAdmin && <ListedJobs />}
      {current === "courses" && isAdmin && <AdminCourses />}
      {current === "lists" && isAdmin && <Taxonomy />}
      {current === "audit" && isAdmin && <Audit />}
    </div>
  );
}
