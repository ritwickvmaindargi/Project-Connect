"use client";
import { useState } from "react";
import { JOB_BOARD_TOOLS, JOB_BOARD_TOOL_LABELS } from "@connect/shared";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Alert, Badge, Button, Card, Empty, ErrorText, Loading, Select, TextInput } from "@/components/ui";

const EXAMPLE: Record<string, string> = {
  greenhouse: "boards.greenhouse.io/acme", lever: "jobs.lever.co/acme", ashby: "jobs.ashbyhq.com/acme", smartrecruiters: "jobs.smartrecruiters.com/Acme",
};

/**
 * Admin console: companies whose public career boards Cohort reads real jobs from (DECISIONS JI1-JI9). Once a day each board's
 * India jobs are added as "Listed by Cohort", kept open while the employer lists them and closed when they come down.
 */
export function CareerBoards({ platformName, onChanged }: { platformName: string; onChanged: () => void }) {
  const { data, reload } = useApi<any>("/admin/job-sources");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ ats: "greenhouse", board: "", employerName: "" });
  const [note, setNote] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  if (!data) return <Loading />;
  const done = (msg: string) => { setNote(msg); reload(); onChanged(); };
  const runNow = (s: any) => run(async () => {
    const r = await api<any>(`/admin/job-sources/${s.id}/run`, { method: "POST" });
    done(r.ok ? `${s.employerName}: ${r.added} new, ${r.closed} closed, ${r.reopened} reopened.` : `${s.employerName}: couldn't read the board (${r.error}).`);
  });
  const add = () => run(async () => {
    const r = await api<any>("/admin/job-sources", { body: form });
    setAdding(false);
    setForm({ ats: "greenhouse", board: "", employerName: "" });
    done(`${form.employerName} added: ${r.result.added} India job${r.result.added === 1 ? "" : "s"} listed.`);
  });
  const active = data.items.filter((s: any) => s.active);
  const openTotal = data.items.reduce((n: number, s: any) => n + s.openJobs, 0);
  return (
    <Card title="Career boards (real jobs, updated daily)" actions={!adding && <Button size="sm" onClick={() => { setAdding(true); setNote(null); }}>Add a company</Button>}>
      <p className="mb-3 text-sm text-muted">
        {platformName} reads these companies&apos; public career boards once a day. Their India jobs show as &ldquo;Listed by {platformName}&rdquo;, stay open while the
        company lists them and close when the company takes them down. Jobs whose title matches no role on {platformName} are left out.{" "}
        <b className="text-ink">{active.length}</b> companies active, <b className="text-ink">{openTotal}</b> open jobs.
      </p>
      {note && <div className="mb-3"><Alert tone="good">{note}</Alert></div>}
      <ErrorText error={error} />
      {adding && (
        <div className="mb-4 grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-3">
          <Select label="Hiring tool" value={form.ats} onChange={(e) => setForm({ ...form, ats: e.target.value })}
            options={JOB_BOARD_TOOLS.map((t) => ({ value: t, label: JOB_BOARD_TOOL_LABELS[t] }))} />
          <TextInput label="Board name or careers link" value={form.board} placeholder={EXAMPLE[form.ats]} onChange={(e) => setForm({ ...form, board: e.target.value })}
            hint="Open a job on the company's careers page; the link shows which hiring tool it uses." />
          <TextInput label="Employer name" value={form.employerName} placeholder="Acme" onChange={(e) => setForm({ ...form, employerName: e.target.value })} />
          <div className="flex gap-2 sm:col-span-3">
            <Button size="sm" busy={busy} disabled={!form.board.trim() || form.employerName.trim().length < 2} onClick={add}>Check board and add</Button>
            <Button size="sm" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        </div>
      )}
      <ul className="divide-y divide-line">
        {data.items.map((s: any) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <b>{s.employerName}</b>
                <span className="text-muted">{JOB_BOARD_TOOL_LABELS[s.ats as keyof typeof JOB_BOARD_TOOL_LABELS]} · {s.board}</span>
                {!s.active && <Badge>Paused</Badge>}
                {s.lastOk === false && <Badge tone="bad">Last read failed</Badge>}
              </div>
              <div className="mt-0.5 text-muted">
                <b className="text-ink">{s.openJobs}</b> open jobs · {s.applyClicks} went to apply ·{" "}
                {s.lastRunAt ? <>read {fmtDate(s.lastRunAt)}{s.lastOk ? `: ${s.lastAdded} new, ${s.lastClosed} closed, ${s.lastSkipped} left out (no matching role)` : `: ${s.lastError}`}</> : "not read yet"}
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="secondary" busy={busy} onClick={() => runNow(s)}>Update now</Button>
              <Button size="sm" variant="secondary" busy={busy} onClick={() => run(async () => { await api(`/admin/job-sources/${s.id}`, { method: "PATCH", body: { active: !s.active } }); done(`${s.employerName} ${s.active ? "paused: its jobs stay until they close" : "resumed"}.`); })}>
                {s.active ? "Pause" : "Resume"}
              </Button>
              <Button size="sm" variant="danger" busy={busy} onClick={() => confirm(`Remove ${s.employerName}? Its ${s.openJobs} open jobs will close.`) && run(async () => {
                const r = await api<any>(`/admin/job-sources/${s.id}`, { method: "DELETE" });
                done(`${s.employerName} removed; ${r.closedJobs} jobs closed.`);
              })}>Remove</Button>
            </div>
          </li>
        ))}
        {!data.items.length && <Empty>No career boards yet. Press &ldquo;Add a company&rdquo;.</Empty>}
      </ul>
    </Card>
  );
}
