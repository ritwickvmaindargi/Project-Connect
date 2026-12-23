"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api, fmtDate, salaryText } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Alert, Badge, Button, Card, Checkbox, Empty, ErrorText, Loading, PageHeader, Select, TextInput } from "@/components/ui";
import { ReferredTag } from "@/components/referrals";
import { AppStatus, label } from "@/components/status";
import { JobForm, jobBody, jobFromApi } from "@/components/JobForm";
import { RejectForm } from "@/components/rejection";

export default function ManageJob() {
  const { id, jobId } = useParams<{ id: string; jobId: string }>();
  const job = useApi<any>(`/jobs/${jobId}`);
  const company = useApi<any>(`/companies/${id}`);
  const [status, setStatus] = useState("active");
  const [q, setQ] = useState("");
  const apps = useApi<any>(`/jobs/${jobId}/applications?status=${status === "active" ? "" : status}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [hired, setHired] = useState("");
  const { busy, error, run } = useAction();
  const [rejecting, setRejecting] = useState(false);
  const reject = useAction();
  const edit = useAction();
  if (job.error) return <Alert tone="bad">{job.error.message}</Alert>;
  if (!job.data || !company.data) return <Loading />;
  const j = job.data;
  const reload = () => { job.reload(); apps.reload(); setSelected([]); setRejecting(false); };
  const act = (path: string, body?: unknown, method = "POST") => run(async () => { await api(path, { method, body: body ?? {} }); reload(); });
  return (
    <div className="space-y-6">
      <PageHeader title={j.title} subtitle={<><Link href={`/companies/${id}/manage?tab=jobs`} className="underline">{company.data.name} jobs</Link> · <Badge tone={j.status === "open" ? "good" : "neutral"}>{label("jobStatus", j.status)}</Badge> · {salaryText(j.salary)}{j.expiresAt && j.status === "open" && <> · closes {fmtDate(j.expiresAt)} unless renewed</>}</>}
        actions={<Link href={`/jobs/${jobId}`} className="text-sm underline">Public page</Link>} />
      <ErrorText error={error} />
      <Card title="Actions">
        <div className="flex flex-wrap items-end gap-2">
          {j.status === "draft" && <Button busy={busy} onClick={() => act(`/jobs/${jobId}/publish`)}>Publish</Button>}
          {["draft", "open"].includes(j.status) && <Button variant="secondary" onClick={() => setEditing(!editing)}>{editing ? "Close editor" : "Edit"}</Button>}
          {["open", "auto_closed"].includes(j.status) && <Button variant="secondary" busy={busy} onClick={() => act(`/jobs/${jobId}/renew`)}>Renew 60 days</Button>}
          {["open", "auto_closed"].includes(j.status) && (
            <span className="flex items-end gap-2">
              <TextInput label="Hired (optional)" type="number" value={hired} onChange={(e) => setHired(e.target.value)} className="w-24 rounded-md border border-line px-2 py-2 text-sm" />
              <Button variant="secondary" busy={busy} onClick={() => confirm("Mark the position finalized? It leaves search and active applicants are told.") && act(`/jobs/${jobId}/finalize`, { hiredCount: hired ? Number(hired) : null })}>Finalize position</Button>
            </span>
          )}
          <Button variant="danger" busy={busy} onClick={() => confirm("Delete this job? Applicants will see Job removed.") && act(`/jobs/${jobId}`, undefined, "DELETE")}>Delete</Button>
        </div>
        {j.status === "open" && <p className="mt-2 text-xs text-muted">Changing salary or visa fields on an open job shows an “Updated” date to applicants.</p>}
      </Card>
      {editing && (
        <Card title="Edit job">
          <JobForm initial={jobFromApi(j)} isAgency={company.data.type === "agency"} companyId={id} busy={edit.busy} error={edit.error} submitLabel="Save changes"
            onSubmit={(v) => edit.run(async () => { await api(`/jobs/${jobId}`, { method: "PATCH", body: jobBody(v) }); setEditing(false); reload(); })} />
        </Card>
      )}
      <Card title={`Applicants${apps.data ? ` (${apps.data.counts.active} active of ${apps.data.counts.total})` : ""}`}>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Select label="Show" value={status} onChange={(e) => setStatus(e.target.value)} options={[
            { value: "active", label: "Active" }, { value: "all", label: "All" }, { value: "applied", label: "New" }, { value: "shortlisted", label: "Shortlisted" },
            { value: "interview", label: "Interview" }, { value: "hired", label: "Hired" }, { value: "rejected", label: "Rejected" }, { value: "expired", label: "Expired" }]} />
          <TextInput label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or headline" />
          {selected.length > 0 && <Button variant="danger" onClick={() => setRejecting(true)}>Reject {selected.length} selected</Button>}
        </div>
        {rejecting && selected.length > 0 && (
          <div className="mb-3">
            <RejectForm count={selected.length} jobSkills={j.skills} busy={reject.busy} error={reject.error}
              afterInterview={!!apps.data && selected.every((x) => apps.data.items.find((a: any) => a.id === x)?.status === "interview")}
              onSubmit={(r) => reject.run(async () => { await api(`/jobs/${jobId}/applications/bulk-reject`, { body: { applicationIds: selected, ...r } }); reload(); })}
              onCancel={() => setRejecting(false)} />
          </div>
        )}
        {!apps.data ? <Loading /> : (
          <ul className="divide-y divide-line">
            {apps.data.items.map((a: any) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="flex items-start gap-3">
                  <Checkbox label="" aria-label={`Select ${a.name}`} checked={selected.includes(a.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, a.id] : selected.filter((x) => x !== a.id))} />
                  <div>
                    <Link href={`/companies/${id}/manage/applications/${a.id}`} className="font-medium underline">{a.name}</Link> <span className="text-sm text-muted">{a.headline}</span> {a.referral && <ReferredTag name={a.referral.by.name} />}
                    <div className="text-xs text-muted">
                      {a.profile.isFresher ? "Fresher" : a.profile.currentJob ? `${a.profile.currentJob.title} at ${a.profile.currentJob.company.name}` : ""} · applied {fmtDate(a.submittedAt)} {a.rejection ? <> · {label("rejectionReason", a.rejection.reason)}</> : <> · expires {fmtDate(a.expiresAt)}</>}
                    </div>
                  </div>
                </div>
                <AppStatus status={a.status} />
              </li>
            ))}
            {!apps.data.items.length && <Empty>No applicants here.</Empty>}
          </ul>
        )}
      </Card>
    </div>
  );
}
