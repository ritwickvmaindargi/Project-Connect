"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { EXPERIENCE_LEVELS, EXPERIENCE_LEVEL_INFO, LIMITS } from "@connect/shared";
import { api, fmtDate, qs } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { locationLabel, locationOptions, roleOptions, useTaxonomy } from "@/lib/taxonomy";
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorText, Loading, MultiPick, Select, TextArea, TextInput } from "./ui";

const countryNames = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
const countryName = (c: string) => countryNames?.of(c) ?? c;

export const INVITE_STATUS: Record<string, { text: string; tone: "neutral" | "good" | "warn" | "bad" | "info" }> = {
  pending: { text: "Waiting for reply", tone: "info" },
  accepted: { text: "Accepted", tone: "good" },
  declined: { text: "Declined", tone: "bad" },
  withdrawn: { text: "Withdrawn", tone: "neutral" },
  expired: { text: "Expired", tone: "neutral" },
};
export const InviteStatus = ({ status }: { status: string }) => <Badge tone={INVITE_STATUS[status]?.tone ?? "neutral"}>{INVITE_STATUS[status]?.text ?? status}</Badge>;

/**
 * Find candidates (19 Dec): search people who are Open to work by region, position, certification and
 * experience level, then invite them for an interview. Only for Owners, Admins and Recruiters of a verified company.
 */
export function FindCandidates({ company, onSent }: { company: any; onSent?: () => void }) {
  const tax = useTaxonomy();
  const [f, setF] = useState<{ country: string; locationId: string; roleId: string; level: string; q: string; certIds: number[] }>({ country: "IN", locationId: "", roleId: "", level: "", q: "", certIds: [] });
  const [query, setQuery] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const { data: res, error, reload } = useApi<any>(query ? `/talent/candidates?${query}&page=${page}` : null);
  const { data: quota, reload: reloadQuota } = useApi<any>(company.verified ? `/talent/quota?companyId=${company.id}` : null);
  const [inviting, setInviting] = useState<any>(null);
  const countries = useMemo(() => [...new Set((tax?.locations ?? []).map((l) => l.country).filter((c): c is string => !!c && c !== "ZZ"))]
    .sort((a, b) => (a === "IN" ? -1 : b === "IN" ? 1 : countryName(a).localeCompare(countryName(b)))), [tax]);
  const cities = useMemo(() => locationOptions((tax?.locations ?? []).filter((l) => !f.country || l.country === f.country || l.country === "ZZ")), [tax, f.country]);

  if (!company.verified) return <Alert>Once {company.name} is verified, you can search people who are open to work and invite them for interviews.</Alert>;
  if (!tax) return <Loading />;
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value, ...(k === "country" ? { locationId: "" } : {}) });
  const search = () => {
    setPage(1);
    setQuery(qs({ companyId: company.id, country: f.locationId ? undefined : f.country || undefined, locationId: f.locationId || undefined, roleId: f.roleId || undefined, level: f.level || undefined, q: f.q || undefined, certIds: f.certIds.length ? f.certIds.join(",") : undefined }));
  };
  return (
    <div className="space-y-4">
      <Card title="Find candidates">
        <p className="mb-3 text-sm text-muted">Only people who turned on <b>Open to work</b> appear here. People who work at {company.name} are never shown, and their contact details are shared only if they accept your invitation.</p>
        <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <Select label="Country *" value={f.country} onChange={set("country")} placeholder="Choose…" options={countries.map((c) => ({ value: c, label: countryName(c) }))} />
          <Select label="City or region" value={f.locationId} onChange={set("locationId")} placeholder="Anywhere in the country" options={cities.map((l) => ({ value: l.id, label: l.name }))} />
          <Select label="Position" value={f.roleId} onChange={set("roleId")} placeholder="Any position" options={roleOptions(tax.roles).map((r) => ({ value: r.id, label: r.name }))} />
          <Select label="Experience level" value={f.level} onChange={set("level")} placeholder="Any level" options={EXPERIENCE_LEVELS.map((l) => ({ value: l, label: EXPERIENCE_LEVEL_INFO[l].label }))} />
          <MultiPick label="Must have certifications" items={tax.certifications.filter((c) => c.active !== false)} value={f.certIds} onChange={(v) => setF({ ...f, certIds: v })} max={LIMITS.candidateCertFiltersMax} hint="Only people with all of these, still valid" />
          <TextInput label="Keywords" value={f.q} onChange={set("q")} placeholder="Name, headline or skill" />
          <div className="flex items-end gap-3 sm:col-span-3">
            <Button type="submit" disabled={!f.country && !f.locationId}>Search</Button>
            {quota && <span className="text-sm text-muted">You can send {quota.left} more interview invitation{quota.left === 1 ? "" : "s"} today.</span>}
          </div>
        </form>
      </Card>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {query && !res && !error && <Loading />}
      {res && (
        <div className="space-y-3">
          <p className="text-sm text-muted">{res.total} {res.total === 1 ? "person" : "people"} open to work</p>
          {res.items.map((p: any) => <CandidateCard key={p.id} p={p} onInvite={() => setInviting(p)} />)}
          {!res.items.length && <Card><Empty>Nobody matches yet. Try a wider region or fewer filters.</Empty></Card>}
          <div className="flex gap-2">
            {res.page > 1 && <Button variant="secondary" onClick={() => setPage(res.page - 1)}>Previous</Button>}
            {res.page * res.pageSize < res.total && <Button variant="secondary" onClick={() => setPage(res.page + 1)}>Next</Button>}
          </div>
        </div>
      )}
      {inviting && <InviteDialog company={company} person={inviting} onClose={() => setInviting(null)} onSent={() => { setInviting(null); reload(); reloadQuota(); onSent?.(); }} />}
    </div>
  );
}

function CandidateCard({ p, onInvite }: { p: any; onInvite: () => void }) {
  const level = p.careerStage === "student" ? "Student" : p.careerStage === "fresher" ? "Fresher" : `${p.experienceYears} yrs experience`;
  const open = p.invite && (p.invite.status === "pending" || p.invite.status === "accepted");
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Avatar src={p.avatarUrl} name={p.name} size={52} />
          <div>
            <Link href={`/people/${p.id}`} className="text-lg font-semibold text-brand-700 hover:underline">{p.name}</Link>
            <p className="text-sm text-muted">{p.headline}</p>
            <p className="mt-0.5 text-sm">{[p.primaryRole?.name, p.location?.name, level].filter(Boolean).join(" · ")}</p>
            {p.currentJob && <p className="text-sm text-muted">Now: {p.currentJob.title} at {p.currentJob.company.name}</p>}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          {open ? <InviteStatus status={p.invite.status} /> : <Button onClick={onInvite}>Invite for interview</Button>}
          {p.invite && <span className="text-xs text-muted">Invited {fmtDate(p.invite.sentAt)}{!open ? ` · ${INVITE_STATUS[p.invite.status]?.text}` : ""}</span>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <Badge tone="good">Open to work</Badge>
        {p.openToWork.roles.length > 0 && <Badge>Wants: {p.openToWork.roles.map((r: any) => r.name).join(", ")}</Badge>}
        {p.openToWork.locations.length > 0 && <Badge>In: {p.openToWork.locations.map((l: any) => locationLabel(l)).join("; ")}</Badge>}
        <Badge tone={p.verifiedWorkHistory.verified ? "info" : "neutral"}>Verified jobs: {p.verifiedWorkHistory.verified} of {p.verifiedWorkHistory.total}</Badge>
        {p.certifications.map((c: any) => <Badge key={c.name} tone={c.matches ? "warn" : "neutral"}>🏅 {c.name}{c.viaCourse ? " (course)" : ""}</Badge>)}
      </div>
      {p.skills.length > 0 && <p className="mt-2 text-xs text-muted">Skills: {p.skills.join(", ")}</p>}
    </Card>
  );
}

function InviteDialog({ company, person, onClose, onSent }: { company: any; person: any; onClose: () => void; onSent: () => void }) {
  const { data: jobs } = useApi<any[]>(`/companies/${company.id}/jobs`);
  const [jobId, setJobId] = useState("");
  const [message, setMessage] = useState(`Hi ${person.name.split(" ")[0]}, I'm hiring at ${company.name} and your profile caught my eye. Would you be open to an interview?`);
  const { busy, error, run } = useAction();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const field = (n: string) => error?.details?.find((d: any) => d.field === n)?.message;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="invite-title" onClick={onClose}>
      <div className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="invite-title" className="text-lg font-semibold">Invite {person.name} for an interview</h2>
        <p className="mb-3 text-sm text-muted">They get a notification and an email. If they accept, you will see their email and phone on the Invitations tab. Invitations lapse after {LIMITS.inviteExpiryDays} days without a reply.</p>
        <div className="space-y-3">
          <Select label="For a job (optional)" value={jobId} onChange={(e) => setJobId(e.target.value)} placeholder="No specific job" options={(jobs ?? []).filter((j) => j.status === "open").map((j) => ({ value: j.id, label: j.title }))} />
          <TextArea label="Your note" rows={5} maxLength={LIMITS.inviteMessageMax} value={message} onChange={(e) => setMessage(e.target.value)} error={field("message")} hint={`${message.length}/${LIMITS.inviteMessageMax}`} />
          {!field("message") && <ErrorText error={error} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button busy={busy} onClick={() => run(async () => { await api("/talent/invites", { body: { companyId: company.id, candidateId: person.id, jobId: jobId || null, message } }); onSent(); })}>Send invitation</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Interview invitations the company sent, with contact details once accepted. */
export function SentInvites({ company }: { company: any }) {
  const { data, reload } = useApi<any[]>(`/companies/${company.id}/invites`);
  const { run } = useAction();
  if (!data) return <Loading />;
  return (
    <Card title="Interview invitations">
      <ul className="divide-y divide-line">
        {data.map((i) => (
          <li key={i.id} className="py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <Avatar src={i.candidate.avatarUrl} name={i.candidate.name} size={36} />
                <div>
                  <Link href={`/people/${i.candidate.id}`} className="font-medium underline">{i.candidate.name}</Link>
                  <span className="text-sm text-muted"> · {i.candidate.headline}</span>
                  <div className="text-xs text-muted">{i.job ? `For ${i.job.title} · ` : ""}Sent {fmtDate(i.sentAt)}{i.invitedBy ? ` by ${i.invitedByMe ? "you" : i.invitedBy}` : ""}{i.answeredAt ? ` · Answered ${fmtDate(i.answeredAt)}` : i.status === "pending" ? ` · Lapses ${fmtDate(i.expiresAt)}` : ""}</div>
                  {i.reply && <p className="mt-1 text-sm">“{i.reply}”</p>}
                  {i.contact && <p className="mt-1 text-sm font-medium text-green-800">Contact: <a className="underline" href={`mailto:${i.contact.email}`}>{i.contact.email}</a>{i.contact.phone ? ` · ${i.contact.phone}` : ""}</p>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <InviteStatus status={i.status} />
                {i.status === "pending" && <Button size="sm" variant="ghost" onClick={() => run(async () => { await api(`/companies/${company.id}/invites/${i.id}/withdraw`, { method: "POST" }); reload(); })}>Withdraw</Button>}
              </div>
            </div>
          </li>
        ))}
        {!data.length && <Empty>No invitations yet. Use Find candidates to invite people who are open to work.</Empty>}
      </ul>
    </Card>
  );
}
