"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ProfileView } from "@/components/ProfileView";
import { CAREER_STAGES, CAREER_STAGE_LABELS, EMPLOYMENT_TYPES, LIMITS, OUTSIDE_ENTRY_LABEL } from "@connect/shared";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { industryOptions, locationOptions, roleOptions, useTaxonomy } from "@/lib/taxonomy";
import { Alert, Avatar, Badge, Button, ButtonLink, Card, Checkbox, ErrorText, ImagePickButton, Loading, MultiPick, PageHeader, Select, TextArea, TextInput } from "@/components/ui";
import { uploadImage } from "@/lib/upload";
import { CompanyPicker } from "@/components/CompanyPicker";
import { EntryStatus, label } from "@/components/status";
import { fmtDate } from "@/lib/api";
import { AgeConfirm } from "@/components/AgeConfirm";

const typeOptions = EMPLOYMENT_TYPES.map((t) => ({ value: t, label: label("employmentType", t) }));

/** "My role is not listed" (17 Dec): pick this, then type the role. */
const OTHER_ROLE = "other";

function Basics() {
  const { me, refresh } = useSession();
  const tax = useTaxonomy();
  const p = me!.profile;
  const [f, setF] = useState({
    name: p.name ?? "", headline: p.headline ?? "", summary: p.summary ?? "", phone: me!.profile.contact?.phone ?? "",
    industry: p.industry ?? "", primaryRoleId: p.customRole ? OTHER_ROLE : p.primaryRole?.id ?? "", customRole: p.customRole ?? "", locationId: p.location?.id ?? "", careerStage: p.careerStage,
    skillIds: p.skills.map((s: any) => s.id) as number[],
  });
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const fe = error?.fields ?? {};
  if (!tax) return <Loading />;
  const roles = tax.roles.filter((r) => !f.industry || r.industry === f.industry);
  const skills = tax.skills.filter((s) => !f.industry || !s.industry || s.industry === f.industry);
  const save = () => run(async () => {
    await api("/me/profile", { method: "PATCH", body: {
      name: f.name, headline: f.headline || null, summary: f.summary || null, phone: f.phone || null, careerStage: f.careerStage,
      industry: f.industry || null, ...(f.primaryRoleId === OTHER_ROLE
        ? { primaryRoleId: null, customRole: f.customRole.trim() || null }
        : { primaryRoleId: f.primaryRoleId ? Number(f.primaryRoleId) : null, customRole: null }),
      locationId: f.locationId ? Number(f.locationId) : null, skillIds: f.skillIds,
    } });
    await refresh();
    setSaved(true);
  });
  return (
    <Card title="Profile">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={fe.name} />
        <TextInput label="Headline" value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} error={fe.headline} placeholder="e.g. Backend engineer, Java and Go" />
        <Select label="Career stage" value={f.careerStage} onChange={(e) => setF({ ...f, careerStage: e.target.value })} options={CAREER_STAGES.map((v) => ({ value: v, label: CAREER_STAGE_LABELS[v] }))}
          hint={f.careerStage !== "working" ? "Freshers and Students cannot add work experience." : undefined} error={fe.careerStage} />
        <Select label="Industry" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value, primaryRoleId: "" })} placeholder="Choose…" options={industryOptions} />
        <Select label="Primary role" value={f.primaryRoleId} onChange={(e) => setF({ ...f, primaryRoleId: e.target.value })} placeholder="Choose…"
          options={[...roles.map((r) => ({ value: r.id, label: r.name })), { value: OTHER_ROLE, label: "My role is not listed" }]} error={fe.primaryRoleId} />
        {f.primaryRoleId === OTHER_ROLE && (
          <TextInput label="Your role" value={f.customRole} maxLength={80} onChange={(e) => setF({ ...f, customRole: e.target.value })} error={fe.customRole}
            placeholder="e.g. Solar Energy Consultant" hint="Shown on your profile like any other role." />
        )}
        <Select label="Location" value={f.locationId} onChange={(e) => setF({ ...f, locationId: e.target.value })} placeholder="Choose…" options={locationOptions(tax.locations).map((l) => ({ value: l.id, label: l.name }))} />
        <TextInput label="Phone (private)" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} hint="Only you see this. Companies you apply to see your email and phone." />
      </div>
      <div className="mt-4 space-y-4">
        <MultiPick label="Skills" items={skills} value={f.skillIds} onChange={(skillIds) => setF({ ...f, skillIds })} max={LIMITS.skillsMax} hint="From the skill list" />
        <TextArea label="Summary" value={f.summary} maxLength={LIMITS.summaryMax} onChange={(e) => setF({ ...f, summary: e.target.value })} hint={`${f.summary.length}/${LIMITS.summaryMax}`} error={fe.summary} />
        <ErrorText error={error} />
        {saved && !error && <Alert tone="good">Saved.</Alert>}
        <Button busy={busy} onClick={save}>Save profile</Button>
      </div>
    </Card>
  );
}

function ProfilePicture() {
  const { me, refresh } = useSession();
  const { busy, error, run } = useAction();
  const p = me!.profile;
  return (
    <Card title="Profile picture">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar src={p.avatarUrl} name={p.name} size={88} />
        <div className="space-y-2">
          <p className="text-sm text-muted">A clear photo of your face helps people recognise you. JPG, PNG or WebP, up to 10 MB. We crop it to a square and remove location data.</p>
          <div className="flex gap-2">
            <ImagePickButton busy={busy} onPick={([f]) => run(async () => { await uploadImage("/me/avatar", f); await refresh(); })}>{p.avatarUrl ? "Change picture" : "Upload picture"}</ImagePickButton>
            {p.avatarUrl && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(async () => { await api("/me/avatar", { method: "DELETE" }); await refresh(); })}>Remove</Button>}
          </div>
        </div>
      </div>
      <div className="mt-2"><ErrorText error={error} /></div>
    </Card>
  );
}

function OpenToWork() {
  const { me, refresh } = useSession();
  const tax = useTaxonomy();
  const otw = me!.profile.openToWork;
  const [f, setF] = useState({ openToWork: !!otw?.enabled, roleIds: (otw?.roles ?? []).map((r: any) => r.id), locationIds: (otw?.locations ?? []).map((l: any) => l.id) });
  const { busy, error, run } = useAction();
  if (!tax) return null;
  return (
    <Card title="Open to work">
      <p className="mb-3 text-sm text-muted">Only recruiters at other verified companies can see this. Nobody at your current employer can, and it is never public.</p>
      <div className="space-y-3">
        {!me!.account.adultConfirmed && !f.openToWork
          ? <AgeConfirm why="Open to work is for people 18 or over, because it is how recruiters find you for jobs." />
          : <Checkbox label="I am open to new roles" checked={f.openToWork} onChange={(e) => setF({ ...f, openToWork: e.target.checked })} />}
        {f.openToWork && (
          <div className="grid gap-4 sm:grid-cols-2">
            <MultiPick label="Preferred roles" items={roleOptions(tax.roles)} value={f.roleIds} onChange={(roleIds) => setF({ ...f, roleIds })} max={10} />
            <MultiPick label="Preferred locations" items={locationOptions(tax.locations)} value={f.locationIds} onChange={(locationIds) => setF({ ...f, locationIds })} max={10} />
          </div>
        )}
        <ErrorText error={error} />
        <Button busy={busy} variant="secondary" onClick={() => run(async () => { await api("/me/open-to-work", { method: "PUT", body: f }); await refresh(); })}>Save</Button>
      </div>
    </Card>
  );
}

function EntryActions({ e, onDone }: { e: any; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState<"" | "resubmit" | "exit" | "dispute">("");
  const [f, setF] = useState({ title: e.title, employmentType: e.employmentType, location: e.location ?? "", startDate: e.startDate, endDate: "", reason: "" });
  const act = (path: string, body: unknown, method = "POST") => run(async () => { await api(path, { method, body }); setMode(""); onDone(); });
  const base = `/me/employment/${e.id}`;
  return (
    <div className="mt-2 space-y-2">
      {e.status === "rejected" && <Alert tone="bad">Rejected by the company: {e.rejectionReason}. You can edit and resubmit ({3 - e.resubmitCount} left).</Alert>}
      {(e.proposedTitle || e.proposedStartDate) && (
        <Alert tone="warn">
          The company proposed a correction:{e.proposedTitle && <> title <b>{e.proposedTitle}</b></>}{e.proposedStartDate && <> start date <b>{fmtDate(e.proposedStartDate)}</b></>}.
          <span className="ml-2 inline-flex gap-1">
            <Button size="sm" busy={busy} onClick={() => act(`${base}/correction`, { accept: true })}>Accept</Button>
            <Button size="sm" variant="secondary" busy={busy} onClick={() => act(`${base}/correction`, { accept: false })}>Decline</Button>
          </span>
        </Alert>
      )}
      {e.exitProposedDate && (
        <Alert tone="warn">
          The company proposed {fmtDate(e.exitProposedDate)} as your exit date.
          <span className="ml-2 inline-flex gap-1">
            <Button size="sm" busy={busy} onClick={() => act(`${base}/exit-correction`, { accept: true })}>Accept</Button>
            <Button size="sm" variant="secondary" busy={busy} onClick={() => act(`${base}/exit-correction`, { accept: false })}>Decline</Button>
          </span>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {e.status === "rejected" && e.resubmitCount < 3 && <Button size="sm" variant="secondary" onClick={() => setMode("resubmit")}>Edit and resubmit</Button>}
        {e.isCurrent && ["verified", "not_verified"].includes(e.status) && ["none", "rejected"].includes(e.exitStatus) && <Button size="sm" variant="secondary" onClick={() => setMode("exit")}>I left this job</Button>}
        {e.exitRecordedByCompany && e.exitStatus === "verified" && <Button size="sm" variant="secondary" onClick={() => setMode("dispute")}>Dispute exit</Button>}
        <Button size="sm" variant="danger" busy={busy} onClick={() => confirm("Remove this entry?") && act(base, undefined, "DELETE")}>Remove</Button>
      </div>
      {mode === "resubmit" && (
        <div className="grid gap-3 rounded-md bg-canvas p-3 sm:grid-cols-2">
          <TextInput label="Title" value={f.title} onChange={(x) => setF({ ...f, title: x.target.value })} />
          <Select label="Type" value={f.employmentType} onChange={(x) => setF({ ...f, employmentType: x.target.value })} options={typeOptions} />
          <TextInput label="Location" value={f.location} onChange={(x) => setF({ ...f, location: x.target.value })} />
          <TextInput label="Start date" type="date" value={f.startDate} onChange={(x) => setF({ ...f, startDate: x.target.value })} />
          <Button busy={busy} onClick={() => act(`${base}/resubmit`, { title: f.title, employmentType: f.employmentType, location: f.location || null, startDate: f.startDate }, "PUT")}>Resubmit</Button>
        </div>
      )}
      {mode === "exit" && (
        <div className="flex items-end gap-2 rounded-md bg-canvas p-3">
          <TextInput label="Last working day" type="date" value={f.endDate} onChange={(x) => setF({ ...f, endDate: x.target.value })} />
          <Button busy={busy} onClick={() => act(`${base}/exit`, { endDate: f.endDate })}>Send to company</Button>
        </div>
      )}
      {mode === "dispute" && (
        <div className="space-y-2 rounded-md bg-canvas p-3">
          <TextInput label="What is wrong?" value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} />
          <Button busy={busy} onClick={() => act(`${base}/exit-dispute`, { reason: f.reason })}>Send dispute</Button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}

function Experience() {
  const { me, refresh } = useSession();
  const [adding, setAdding] = useState(false);
  const [company, setCompany] = useState<{ id: string; name: string } | null>(null);
  // 21 Dec (Ritwick): a company that is not on Cohort yet; the job shows as Pending verification.
  const [notOnCohort, setNotOnCohort] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [f, setF] = useState({ title: "", employmentType: "full_time", location: "", startDate: "", endDate: "", isCurrent: true });
  const { busy, error, run } = useAction();
  const fe = error?.fields ?? {};
  const entries = me!.profile.experience;
  const outside = me!.profile.outsideExperience ?? [];
  // 17 Dec: Freshers and Students cannot add work experience.
  const stage = me!.profile.careerStage as keyof typeof CAREER_STAGE_LABELS;
  if (stage !== "working" && entries.length === 0 && outside.length === 0) {
    return (
      <Card title="Work experience">
        <p className="text-sm text-muted">As a {CAREER_STAGE_LABELS[stage]} you do not add work experience, and you can apply for jobs without it. Once you start working, change your career stage to Working professional above to add your job.</p>
      </Card>
    );
  }
  const reset = () => { setAdding(false); setCompany(null); setNotOnCohort(false); setCompanyName(""); };
  const body = { title: f.title, employmentType: f.employmentType, location: f.location || null, startDate: f.startDate, endDate: f.isCurrent ? null : f.endDate || null, isCurrent: f.isCurrent };
  return (
    <Card title="Work experience" actions={!adding && stage === "working" && (
      <span className="flex gap-2">
        <ButtonLink href="/me/import" variant="secondary">Import from CV</ButtonLink>
        <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>Add</Button>
      </span>
    )}>
      <p className="mb-3 text-sm text-muted">Each entry goes to the company for approval. If they do not answer in 14 days it shows as Not verified by company. Jobs at companies that are not on Cohort yet show as {OUTSIDE_ENTRY_LABEL}.</p>
      {adding && (
        <div className="mb-4 space-y-3 rounded-md border border-line p-4">
          {notOnCohort ? (
            <TextInput label="Company name" value={companyName} onChange={(e) => setCompanyName(e.target.value)} error={fe.companyName} hint={`Not on Cohort yet, so this job shows as ${OUTSIDE_ENTRY_LABEL}.`} />
          ) : (
            <CompanyPicker value={company} onChange={setCompany} />
          )}
          {!company && (
            <Checkbox label="My company is not on Cohort yet" checked={notOnCohort} onChange={(e) => setNotOnCohort(e.target.checked)} />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} error={fe.title} />
            <Select label="Employment type" value={f.employmentType} onChange={(e) => setF({ ...f, employmentType: e.target.value })} options={typeOptions} />
            <TextInput label="Location" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
            <TextInput label="Start date" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} error={fe.startDate} />
            {!f.isCurrent && <TextInput label="End date" type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} error={fe.endDate} />}
          </div>
          <Checkbox label="I currently work here" checked={f.isCurrent} onChange={(e) => setF({ ...f, isCurrent: e.target.checked })} />
          <ErrorText error={error} />
          <div className="flex gap-2">
            {notOnCohort ? (
              <Button busy={busy} disabled={!companyName.trim()} onClick={() => run(async () => {
                await api("/me/outside-employment", { body: { companyName, ...body } });
                reset(); await refresh();
              })}>Add</Button>
            ) : (
              <Button busy={busy} disabled={!company} onClick={() => run(async () => {
                await api("/me/employment", { body: { companyId: company!.id, ...body } });
                reset(); await refresh();
              })}>Send for approval</Button>
            )}
            <Button variant="ghost" onClick={reset}>Cancel</Button>
          </div>
        </div>
      )}
      {entries.length === 0 && outside.length === 0 && !adding && <p className="text-sm text-muted">No entries yet.</p>}
      <ul className="divide-y divide-line">
        {entries.map((e: any) => (
          <li key={e.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium">{e.title}</div>
                <div className="text-sm text-muted"><Link className="underline" href={`/companies/${e.company.id}`}>{e.company.name}</Link> · {label("employmentType", e.employmentType)} · {fmtDate(e.startDate)} – {e.isCurrent ? "Present" : fmtDate(e.endDate)}</div>
              </div>
              <EntryStatus status={e.status} exitStatus={e.exitStatus} />
            </div>
            <EntryActions e={e} onDone={refresh} />
          </li>
        ))}
        {outside.map((o: any) => <OutsideEntry key={o.id} o={o} onDone={refresh} />)}
      </ul>
    </Card>
  );
}

/** A job at a company not on Cohort (21 Dec): edit, delete, or send it to the company once it has joined. */
function OutsideEntry({ o, onDone }: { o: any; onDone: () => Promise<void> | void }) {
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ companyName: o.companyName, title: o.title, employmentType: o.employmentType, location: o.location ?? "", startDate: o.startDate, endDate: o.endDate ?? "", isCurrent: o.isCurrent });
  const { busy, error, run } = useAction();
  const fe = error?.fields ?? {};
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium">{o.title}</div>
          <div className="text-sm text-muted">{o.companyName} · {label("employmentType", o.employmentType)} · {fmtDate(o.startDate)} – {o.isCurrent ? "Present" : fmtDate(o.endDate)}</div>
        </div>
        <Badge tone="info">{OUTSIDE_ENTRY_LABEL}</Badge>
      </div>
      {o.companyOnCohort && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-brand-50 px-3 py-2 text-sm">
          <span>{o.companyOnCohort.name} is on Cohort now. Send this job to them to verify.</span>
          <Button size="sm" busy={busy} onClick={() => run(async () => { await api(`/me/outside-employment/${o.id}/move`, { body: { companyId: o.companyOnCohort.id } }); await onDone(); })}>Send for approval</Button>
        </div>
      )}
      {editing ? (
        <div className="mt-2 space-y-3 rounded-md border border-line p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput label="Company name" value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} error={fe.companyName} />
            <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} error={fe.title} />
            <Select label="Employment type" value={f.employmentType} onChange={(e) => setF({ ...f, employmentType: e.target.value })} options={typeOptions} />
            <TextInput label="Location" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
            <TextInput label="Start date" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} error={fe.startDate} />
            {!f.isCurrent && <TextInput label="End date" type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} error={fe.endDate} />}
          </div>
          <Checkbox label="I currently work here" checked={f.isCurrent} onChange={(e) => setF({ ...f, isCurrent: e.target.checked })} />
          <ErrorText error={error} />
          <div className="flex gap-2">
            <Button size="sm" busy={busy} onClick={() => run(async () => {
              await api(`/me/outside-employment/${o.id}`, { method: "PUT", body: { ...f, location: f.location || null, endDate: f.isCurrent ? null : f.endDate || null } });
              setEditing(false); await onDone();
            })}>Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="mt-1 flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
          <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api(`/me/outside-employment/${o.id}`, { method: "DELETE" }); await onDone(); })}>Delete</Button>
        </div>
      )}
      {!editing && <ErrorText error={error} />}
    </li>
  );
}

function SelfDeclared({ kind }: { kind: "education" | "certifications" }) {
  const { me, refresh } = useSession();
  const tax = useTaxonomy();
  const items = kind === "education" ? me!.profile.education : me!.profile.certifications;
  const blank = kind === "education" ? { institution: "", degree: "", field: "", startYear: "", endYear: "" } : { name: "", issuer: "", issuedOn: "", expiresOn: "", credentialRef: "" };
  const [f, setF] = useState<any>(null);
  const [shared, setShared] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    const body = kind === "education"
      ? { institution: f.institution, degree: f.degree, field: f.field || null, startYear: Number(f.startYear), endYear: f.endYear ? Number(f.endYear) : null }
      : { catalogId: f.catalogId ? Number(f.catalogId) : null, name: f.catalogId ? "-" : f.name, issuer: f.catalogId ? "-" : f.issuer, issuedOn: f.issuedOn, expiresOn: f.expiresOn || null, credentialRef: f.credentialRef || null };
    // Education: optional Share to feed (EMP-04). Certifications are always posted; the note is optional.
    const share = f.id ? {} : kind === "education" ? (f.shareToFeed ? { shareToFeed: true, shareNote: f.shareNote || null } : {}) : { shareNote: f.shareNote || null };
    const r = await api<any>(f.id ? `/me/${kind}/${f.id}` : `/me/${kind}`, { method: f.id ? "PUT" : "POST", body: { ...body, ...share } });
    setShared(r?.shared ? r.postId : null);
    setF(null); await refresh();
  });
  const input = (k: string, l: string, type = "text") => <TextInput key={k} label={l} type={type} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />;
  return (
    <Card title={kind === "education" ? "Education" : "Certifications"} actions={!f && <Button size="sm" variant="secondary" onClick={() => setF(blank)}>Add</Button>}>
      {f && (
        <div className="mb-4 grid gap-3 rounded-md border border-line p-4 sm:grid-cols-2">
          {kind === "education"
            ? [input("institution", "Institution"), input("degree", "Degree"), input("field", "Field of study"), input("startYear", "Start year", "number"), input("endYear", "End year", "number")]
            : [
                <div key="catalog" className="sm:col-span-2">
                  <Select label="Certification" value={f.catalogId ?? ""} onChange={(e) => setF({ ...f, catalogId: e.target.value })} placeholder="Not on the list (type it below)"
                    hint="Pick from the list so jobs that require it can recognise it." options={(tax?.certifications ?? []).map((c) => ({ value: c.id, label: `${c.name} · ${c.issuer}` }))} />
                </div>,
                ...(f.catalogId ? [] : [input("name", "Name"), input("issuer", "Issuer")]),
                input("issuedOn", "Issue date", "date"), input("expiresOn", "Expiry date (optional)", "date"), input("credentialRef", "Credential ID or link (optional)"),
              ]}
          {!f.id && kind === "certifications" && (
            <div className="space-y-2 sm:col-span-2">
              <Alert>This certification will be posted to the feed as an Achievement as soon as you save it.</Alert>
              <TextArea label="Add a note to the post (optional)" maxLength={500} value={f.shareNote ?? ""} onChange={(e) => setF({ ...f, shareNote: e.target.value })} hint={`${(f.shareNote ?? "").length}/500`} />
            </div>
          )}
          {!f.id && kind === "education" && (
            <div className="space-y-2 sm:col-span-2">
              <Checkbox label="Share to feed as an Achievement post" checked={!!f.shareToFeed} onChange={(e) => setF({ ...f, shareToFeed: e.target.checked })} />
              {f.shareToFeed && <TextArea label="Add a note (optional)" maxLength={500} value={f.shareNote ?? ""} onChange={(e) => setF({ ...f, shareNote: e.target.value })} hint={`${(f.shareNote ?? "").length}/500`} />}
            </div>
          )}
          <div className="sm:col-span-2"><ErrorText error={error} /></div>
          <div className="flex gap-2"><Button busy={busy} onClick={save}>Save</Button><Button variant="ghost" onClick={() => setF(null)}>Cancel</Button></div>
        </div>
      )}
      <ul className="divide-y divide-line text-sm">
        {items.map((x: any) => (
          <li key={x.id} className="flex items-center justify-between py-2">
            <span>
              {kind === "education" ? <><b>{x.degree}</b>{x.field && `, ${x.field}`} · {x.institution} · {x.startYear}–{x.endYear ?? "present"}</> : <><b>{x.name}</b> · {x.issuer} · {fmtDate(x.issuedOn)}{x.expiresOn && <> · {x.expired ? "expired" : "expires"} {fmtDate(x.expiresOn)}</>}</>}
              {x.course ? <span className="ml-2 text-xs font-medium text-green-800">✓ Verified course · <Link href={`/certificates/${x.course.verifyCode}`} className="underline">certificate</Link></span> : <span className="ml-2 text-xs text-muted">Self-declared</span>}
            </span>
            <span className="flex gap-1">
              {!x.course && <Button size="sm" variant="ghost" onClick={() => setF(kind === "education" ? { ...x, field: x.field ?? "", endYear: x.endYear ?? "" } : { ...x, catalogId: x.catalogId ?? "", expiresOn: x.expiresOn ?? "", credentialRef: x.credentialRef ?? "" })}>Edit</Button>}
              <Button size="sm" variant="ghost" onClick={() => run(async () => { await api(`/me/${kind}/${x.id}`, { method: "DELETE" }); await refresh(); })}>{x.course ? "Remove from profile" : "Delete"}</Button>
            </span>
          </li>
        ))}
        {!items.length && !f && <li className="py-2 text-muted">None yet.</li>}
      </ul>
      {shared && <div className="mt-2"><Alert tone="good">Posted to the feed. <Link href={`/posts/${shared}`} className="underline">See the post</Link></Alert></div>}
    </Card>
  );
}

/** /me shows your profile as others see it; /me?edit=1 (or the Edit profile button) opens the editor. */
export default function MePage() {
  return <Suspense fallback={<Loading />}><MeInner /></Suspense>;
}

function MeInner() {
  const { me, loading } = useSession();
  const sp = useSearchParams();
  const welcome = sp.has("welcome");
  const editing = welcome || sp.has("edit");
  if (loading || isStaff(me)) return <Loading />; // admin accounts have no profile; Nav sends them to the console
  if (!me) return <Alert>Please <Link href="/login" className="underline">log in</Link>.</Alert>;
  if (!editing) return (
    <div className="space-y-6">
      {me.applyReadiness.length > 0 && <Alert tone="warn">To apply for jobs: {me.applyReadiness.join("; ")}. <Link href="/me?edit=1" className="underline">Edit profile</Link></Alert>}
      <ProfileView id={me.account.id} />
    </div>
  );
  return (
    <div className="space-y-6">
      <PageHeader title="Edit your profile" subtitle="Each section saves on its own." actions={<ButtonLink href="/me" variant="secondary">Done, view profile</ButtonLink>} />
      {sp.has("imported") && <Alert tone="good">Added from your CV. Check each section below; jobs at companies not on Cohort show as {OUTSIDE_ENTRY_LABEL}.</Alert>}
      {welcome && <Alert tone="good">Welcome! We sent a verification link to {me.account.email}. Meanwhile, fill in your profile: it is your resume when you apply.</Alert>}
      {me.applyReadiness.length > 0 && <Alert tone="warn">To apply for jobs: {me.applyReadiness.join("; ")}.</Alert>}
      <ProfilePicture />
      <Basics />
      <OpenToWork />
      <Experience />
      <SelfDeclared kind="education" />
      <SelfDeclared kind="certifications" />
    </div>
  );
}
