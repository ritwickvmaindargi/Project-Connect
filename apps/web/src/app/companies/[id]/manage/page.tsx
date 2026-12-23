"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { WORK_MODES } from "@connect/shared";
import { api, fmtDate, salaryText } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FindCandidates, SentInvites } from "@/components/talent";
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorText, ImagePickButton, Loading, PageHeader, Select, Tabs, TextArea, TextInput, VerifiedBadge, YesNo } from "@/components/ui";
import { uploadImage } from "@/lib/upload";
import { EntryStatus, label } from "@/components/status";
import { ReplyScoreManageCard } from "@/components/reply-score";
import { JobForm, jobBody } from "@/components/JobForm";

function WorkEmail({ company, onDone }: { company: any; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <div className="space-y-3">
      {!sent ? (
        <div className="flex flex-wrap items-end gap-2">
          <TextInput label={`Work email @${company.domain}`} value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`you@${company.domain}`} />
          <Button busy={busy} onClick={() => run(async () => { await api(`/companies/${company.id}/work-email/start`, { body: { workEmail: email } }); setSent(true); })}>Send code</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <TextInput label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} />
          <Button busy={busy} onClick={() => run(async () => { await api(`/companies/${company.id}/work-email/confirm`, { body: { code } }); onDone(); })}>Confirm</Button>
          <Button variant="ghost" onClick={() => setSent(false)}>Use another email</Button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}

function Overview({ company, role, reload }: { company: any; role: string; reload: () => void }) {
  const { refresh } = useSession();
  return (
    <div className="space-y-4">
      <Card title="Verification">
        {company.verified ? <Alert tone="good">Verified. Your company can approve employment and publish jobs.</Alert>
          : role === "owner" ? (
            <div className="space-y-3">
              <p className="text-sm">Prove you control <b>{company.domain}</b> by confirming a code sent to your work email there. Until then, you can edit the profile but cannot approve employment, publish jobs, or post.</p>
              <WorkEmail company={company} onDone={async () => { reload(); await refresh(); }} />
            </div>
          ) : <Alert tone="warn">An Owner needs to verify the company domain.</Alert>}
      </Card>
      <ReplyScoreManageCard score={company.replyScore} detail={company.replyScoreDetail} />
      <Card title="Your work email">
        <p className="mb-3 text-sm text-muted">Anyone who holds a company role needs a confirmed work email on {company.domain}. Confirm yours here if you have not already.</p>
        <WorkEmail company={company} onDone={reload} />
      </Card>
    </div>
  );
}

function Approvals({ company }: { company: any }) {
  const { data, reload, loading } = useApi<any[]>(`/companies/${company.id}/employment?view=queue`);
  const { busy, error, run } = useAction();
  const [form, setForm] = useState<{ id: string; kind: string; reason: string; title: string; date: string } | null>(null);
  const act = (entryId: string, path: string, body: unknown) => run(async () => { await api(`/companies/${company.id}/employment/${entryId}/${path}`, { body }); setForm(null); reload(); });
  if (!company.verified) return <Alert tone="warn">Verify the company first to answer employment requests.</Alert>;
  if (loading && !data) return <Loading />;
  return (
    <Card title="Employment requests">
      <p className="mb-3 text-sm text-muted">Unanswered requests show publicly as Not verified by company after 14 days. You can still approve them later.</p>
      <ErrorText error={error} />
      <ul className="divide-y divide-line">
        {(data ?? []).map((e) => {
          const isExit = ["requested", "disputed", "not_verified"].includes(e.exitStatus);
          return (
            <li key={e.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link href={`/people/${e.userId}`} className="font-medium underline">{e.name}</Link> <span className="text-sm text-muted">{e.headline}</span>
                  <div className="text-sm">{e.title} · {label("employmentType", e.employmentType)} · {fmtDate(e.startDate)} – {e.isCurrent ? "Present" : fmtDate(e.endDate)}</div>
                  {isExit && <div className="text-sm">Exit date: <b>{fmtDate(e.exitEndDate)}</b>{e.exitStatus === "disputed" && <> · disputed: “{e.exitReason}”</>}</div>}
                  {(e.proposedTitle || e.proposedStartDate) && <div className="text-sm text-muted">Waiting for the employee to answer your correction.</div>}
                  <div className="text-xs text-muted">Requested {fmtDate(isExit ? e.exitRequestedAt : e.requestedAt)}</div>
                </div>
                <EntryStatus status={e.status} exitStatus={e.exitStatus} />
              </div>
              {e.isSelf ? <p className="text-xs text-muted">This is your own entry; another Admin must answer it.</p> : (
                <div className="flex flex-wrap gap-2">
                  {isExit ? (
                    <>
                      <Button size="sm" busy={busy} onClick={() => act(e.id, "exit-decision", { action: "approve" })}>{e.exitStatus === "disputed" ? "Keep exit" : "Approve exit"}</Button>
                      <Button size="sm" variant="secondary" onClick={() => setForm({ id: e.id, kind: "exit-correct", reason: "", title: "", date: "" })}>Propose another date</Button>
                      <Button size="sm" variant="danger" onClick={() => setForm({ id: e.id, kind: "exit-reject", reason: "", title: "", date: "" })}>{e.exitStatus === "disputed" ? "Withdraw exit" : "Reject"}</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" busy={busy} onClick={() => act(e.id, "decision", { action: "approve" })}>Approve</Button>
                      <Button size="sm" variant="secondary" onClick={() => setForm({ id: e.id, kind: "correct", reason: "", title: e.title, date: e.startDate })}>Propose correction</Button>
                      <Button size="sm" variant="danger" onClick={() => setForm({ id: e.id, kind: "reject", reason: "", title: "", date: "" })}>Reject</Button>
                    </>
                  )}
                </div>
              )}
              {form?.id === e.id && ((fm: NonNullable<typeof form>) => (
                <div className="flex flex-wrap items-end gap-2 rounded-md bg-canvas p-3">
                  {(fm.kind === "reject" || fm.kind === "exit-reject") && <TextInput label="Reason (shown to the employee)" value={fm.reason} onChange={(x) => setForm({ ...fm, reason: x.target.value })} />}
                  {fm.kind === "correct" && <><TextInput label="Title" value={fm.title} onChange={(x) => setForm({ ...fm, title: x.target.value })} /><TextInput label="Start date" type="date" value={fm.date} onChange={(x) => setForm({ ...fm, date: x.target.value })} /></>}
                  {fm.kind === "exit-correct" && <TextInput label="Exit date" type="date" value={fm.date} onChange={(x) => setForm({ ...fm, date: x.target.value })} />}
                  <Button size="sm" busy={busy} onClick={() => {
                    if (fm.kind === "reject") act(e.id, "decision", { action: "reject", reason: fm.reason });
                    else if (fm.kind === "correct") act(e.id, "decision", { action: "correct", ...(fm.title !== e.title ? { title: fm.title } : {}), ...(fm.date !== e.startDate ? { startDate: fm.date } : {}) });
                    else if (fm.kind === "exit-reject") act(e.id, "exit-decision", { action: "reject", reason: fm.reason });
                    else act(e.id, "exit-decision", { action: "correct", endDate: fm.date });
                  }}>Send</Button>
                  <Button size="sm" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
                </div>
              ))(form!)}
            </li>
          );
        })}
        {data && !data.length && <Empty>Nothing waiting. 🎉</Empty>}
      </ul>
    </Card>
  );
}

function Members({ company, role }: { company: any; role: string }) {
  const { data, reload } = useApi<any>(`/companies/${company.id}/members`);
  const verified = useApi<any[]>(`/companies/${company.id}/employment?view=verified`);
  const { busy, error, run } = useAction();
  const [exit, setExit] = useState<{ id: string; date: string } | null>(null);
  if (!data) return <Loading />;
  const setRole = (userId: string, r: string) => run(async () => { await api(`/companies/${company.id}/members`, { method: "PUT", body: { userId, role: r } }); reload(); });
  const roleOpts = [{ value: "admin", label: "Admin" }, { value: "recruiter", label: "Recruiter" }, { value: "content_editor", label: "Content editor" }];
  return (
    <div className="space-y-4">
      <ErrorText error={error} />
      <Card title="Members">
        <ul className="divide-y divide-line">
          {data.members.map((m: any) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><Link href={`/people/${m.userId}`} className="font-medium underline">{m.name}</Link> <span className="text-muted">{m.workEmail}</span></span>
              <span className="flex items-center gap-2">
                {m.role === "owner" ? <Badge tone="info">Owner</Badge> : (
                  <select aria-label={`Role for ${m.name}`} className="rounded-md border border-line px-2 py-1" value={m.role} disabled={m.role === "admin" && role !== "owner"} onChange={(e) => setRole(m.userId, e.target.value)}>
                    {roleOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                )}
                {role === "owner" && m.role !== "owner" && <Button size="sm" variant="ghost" busy={busy} onClick={() => confirm(`Make ${m.name} an Owner? You will become an Admin.`) && run(async () => { await api(`/companies/${company.id}/transfer-ownership`, { body: { userId: m.userId } }); reload(); })}>Make owner</Button>}
                {m.role !== "owner" && <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api(`/companies/${company.id}/members/${m.userId}`, { method: "DELETE" }); reload(); })}>Remove</Button>}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Verified employees without a role">
        <p className="mb-2 text-sm text-muted">Roles can only go to verified current employees who have confirmed a work email on {company.domain}.</p>
        <ul className="divide-y divide-line">
          {data.verifiedEmployees.map((m: any) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><Link href={`/people/${m.userId}`} className="underline">{m.name}</Link> · {m.title}</span>
              {m.hasWorkEmail ? (
                <span className="flex gap-1">{roleOpts.filter((o) => role === "owner" || o.value !== "admin").map((o) => <Button key={o.value} size="sm" variant="secondary" busy={busy} onClick={() => setRole(m.userId, o.value)}>Make {o.label.toLowerCase()}</Button>)}</span>
              ) : <span className="text-muted">Needs to confirm a work email first</span>}
            </li>
          ))}
          {!data.verifiedEmployees.length && <Empty>No one yet.</Empty>}
        </ul>
      </Card>
      <Card title="Record an exit">
        <p className="mb-2 text-sm text-muted">If someone has left but not updated their profile, record their exit. They can dispute it within 14 days.</p>
        <ul className="divide-y divide-line">
          {(verified.data ?? []).filter((e) => e.isCurrent && !e.isSelf).map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{e.name} · {e.title}</span>
              {exit?.id === e.id ? (
                <span className="flex items-end gap-2">
                  <TextInput label="Last day" type="date" value={exit!.date} onChange={(x) => setExit({ id: e.id, date: x.target.value })} />
                  <Button size="sm" busy={busy} onClick={() => run(async () => { await api(`/companies/${company.id}/employment/${e.id}/record-exit`, { body: { endDate: exit!.date } }); setExit(null); verified.reload(); reload(); })}>Record</Button>
                </span>
              ) : <Button size="sm" variant="ghost" onClick={() => setExit({ id: e.id, date: "" })}>Record exit</Button>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Policies({ company }: { company: any }) {
  const p = company.policies ?? {};
  const [f, setF] = useState({
    noticePeriodDays: p.noticePeriodDays ?? "", buyoutAllowed: p.buyoutAllowed ?? null, workMode: p.workMode ?? "", probationMonths: p.probationMonths ?? "",
    relocationSupport: p.relocationSupport ?? null, defaultVisaSponsorship: p.defaultVisaSponsorship ?? null, defaultHiringForeigners: p.defaultHiringForeigners ?? null,
  });
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Card title="Company policies">
      <p className="mb-3 text-sm text-muted">Shown on your company page, on every job, and in your employees&apos; current-job block. Jobs can override work mode, visa and foreigner fields.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextInput label="Notice period (days)" type="number" value={f.noticePeriodDays} onChange={(e) => setF({ ...f, noticePeriodDays: e.target.value })} />
        <YesNo label="Notice buyout allowed" value={f.buyoutAllowed} onChange={(v) => setF({ ...f, buyoutAllowed: v })} />
        <Select label="Default work mode" value={f.workMode} onChange={(e) => setF({ ...f, workMode: e.target.value })} placeholder="Not stated" options={WORK_MODES.map((m) => ({ value: m, label: label("workMode", m) }))} />
        <TextInput label="Probation (months)" type="number" value={f.probationMonths} onChange={(e) => setF({ ...f, probationMonths: e.target.value })} />
        <YesNo label="Relocation support" value={f.relocationSupport} onChange={(v) => setF({ ...f, relocationSupport: v })} />
        <YesNo label="Visa sponsorship (default)" value={f.defaultVisaSponsorship} onChange={(v) => setF({ ...f, defaultVisaSponsorship: v })} />
        <YesNo label="Hires foreign nationals (default)" value={f.defaultHiringForeigners} onChange={(v) => setF({ ...f, defaultHiringForeigners: v })} />
      </div>
      <div className="mt-4 space-y-2">
        <ErrorText error={error} />
        {saved && <Alert tone="good">Saved.</Alert>}
        <Button busy={busy} onClick={() => run(async () => {
          await api(`/companies/${company.id}/policies`, { method: "PUT", body: { ...f, noticePeriodDays: f.noticePeriodDays === "" ? null : Number(f.noticePeriodDays), probationMonths: f.probationMonths === "" ? null : Number(f.probationMonths), workMode: f.workMode || null } });
          setSaved(true);
        })}>Save policies</Button>
      </div>
    </Card>
  );
}

function Jobs({ company }: { company: any }) {
  const router = useRouter();
  const { data, reload } = useApi<any[]>(`/companies/${company.id}/jobs`);
  const [creating, setCreating] = useState(false);
  const { busy, error, run } = useAction();
  if (creating) {
    return (
      <Card title="New job">
        <JobForm policy={company.policies} isAgency={company.type === "agency"} companyId={company.id} busy={busy} error={error} submitLabel="Save draft"
          onSubmit={(v) => run(async () => { const r = await api<{ id: string }>(`/companies/${company.id}/jobs`, { body: jobBody(v) }); router.push(`/companies/${company.id}/manage/jobs/${r.id}`); })} />
      </Card>
    );
  }
  return (
    <Card title="Jobs" actions={<Button size="sm" onClick={() => setCreating(true)}>New job</Button>}>
      <ul className="divide-y divide-line">
        {(data ?? []).map((j) => (
          <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div>
              <Link href={`/companies/${company.id}/manage/jobs/${j.id}`} className="font-medium underline">{j.title}</Link>
              <div className="text-sm text-muted">{salaryText(j.salary)} · {j.locations.map((l: any) => l.name).join(", ")}</div>
            </div>
            <div className="flex items-center gap-2 text-sm">
              {j.newApplications > 0 && <Badge tone="info">{j.newApplications} new</Badge>}
              <span className="text-muted">{j.activeApplications} active</span>
              <Badge tone={j.status === "open" ? "good" : "neutral"}>{label("jobStatus", j.status)}</Badge>
            </div>
          </li>
        ))}
        {data && !data.length && <Empty>No jobs yet.</Empty>}
      </ul>
      <button className="hidden" onClick={reload} />
    </Card>
  );
}

function CompanyLogo({ company, reload }: { company: any; reload: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar src={company.logoUrl} name={company.name} size={72} square />
      <div className="flex gap-2">
        <ImagePickButton busy={busy} onPick={([f]) => run(async () => { await uploadImage(`/companies/${company.id}/logo`, f); reload(); })}>{company.logoUrl ? "Change logo" : "Upload logo"}</ImagePickButton>
        {company.logoUrl && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(async () => { await api(`/companies/${company.id}/logo`, { method: "DELETE" }); reload(); })}>Remove</Button>}
      </div>
      <div className="w-full"><ErrorText error={error} /></div>
    </div>
  );
}

function ProfileTab({ company, reload }: { company: any; reload: () => void }) {
  const [f, setF] = useState({ name: company.name, website: company.website, about: company.about ?? "" });
  const { busy, error, run } = useAction();
  return (
    <Card title="Company profile">
      <div className="space-y-4">
        <CompanyLogo company={company} reload={reload} />
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextInput label="Website" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
        <TextArea label="About" value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} rows={6} />
        <ErrorText error={error} />
        <Button busy={busy} onClick={() => run(async () => { await api(`/companies/${company.id}`, { method: "PATCH", body: { ...f, about: f.about || null } }); reload(); })}>Save</Button>
      </div>
    </Card>
  );
}

function Manage() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const tab = sp.get("tab") ?? "overview";
  const { data: company, error, reload } = useApi<any>(`/companies/${id}`);
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!company) return <Loading />;
  const role = company.viewerRole;
  if (role === "content_editor") return <Alert>Content editors manage the company&apos;s posts. <Link href={`/companies/${id}/blogs`} className="underline">Go to posts</Link></Alert>;
  if (!role) return <Alert tone="bad">You need a Recruiter, Admin or Owner role here.</Alert>;
  const isAdmin = role === "owner" || role === "admin";
  const tabs = [
    { id: "overview", label: "Overview" },
    ...(isAdmin ? [{ id: "approvals", label: "Employment requests" }, { id: "members", label: "Members" }, { id: "policies", label: "Policies" }, { id: "profile", label: "Profile" }] : []),
    { id: "jobs", label: "Jobs" },
    { id: "talent", label: "Find candidates" },
    { id: "invites", label: "Invitations" },
    ...(isAdmin ? [{ id: "posts", label: "Posts" }] : []),
  ];
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{company.name} <VerifiedBadge verified={company.verified} /></span>} subtitle={<>You are {label("companyRole", role)} · <Link href={`/companies/${id}`} className="underline">Public page</Link></>} />
      <Tabs tabs={tabs} value={tab} onChange={(t) => (t === "posts" ? router.push(`/companies/${id}/blogs`) : router.replace(`/companies/${id}/manage?tab=${t}`))} />
      {tab === "overview" && <Overview company={company} role={role} reload={reload} />}
      {tab === "approvals" && isAdmin && <Approvals company={company} />}
      {tab === "members" && isAdmin && <Members company={company} role={role} />}
      {tab === "policies" && isAdmin && <Policies company={company} />}
      {tab === "profile" && isAdmin && <ProfileTab company={company} reload={reload} />}
      {tab === "jobs" && <Jobs company={company} />}
      {tab === "talent" && <FindCandidates company={company} />}
      {tab === "invites" && <SentInvites company={company} />}
    </div>
  );
}
export default function Page() { return <Suspense><Manage /></Suspense>; }
