"use client";
import Link from "next/link";
import { useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Alert, Badge, Button, Card, Empty, ErrorText, Loading } from "@/components/ui";
import { JobForm, jobFromApi, listedJobBody } from "@/components/JobForm";
import { CareerBoards } from "./CareerBoards";

const STATUS: Record<string, { label: string; tone: "good" | "warn" | "neutral" | "bad" }> = {
  open: { label: "Open", tone: "good" }, draft: { label: "Draft", tone: "warn" }, finalized: { label: "Closed", tone: "neutral" }, auto_closed: { label: "Closed after 60 days", tone: "neutral" },
};

/** Admin console: jobs the platform lists for other employers ("Listed by Cohort"). Platform admins only. */
export function ListedJobs() {
  const { data, reload } = useApi<any>("/admin/platform-jobs");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [show, setShow] = useState<"hand" | "boards">("hand");
  const { busy, error, run } = useAction();
  if (!data) return <Loading />;
  const name = data.platformName;
  if (editing) return <ListedJobEditor id={editing} platformName={name} onDone={() => { setEditing(null); reload(); }} />;
  const act = (id: string, path: string, method = "POST", body?: unknown) => run(async () => { await api(`/admin/platform-jobs/${id}${path}`, { method, body }); reload(); });
  const fromBoards = data.items.filter((j: any) => j.fromCareerBoard);
  const items = show === "boards" ? fromBoards : data.items.filter((j: any) => !j.fromCareerBoard);
  return (
    <div className="space-y-4">
    <CareerBoards platformName={name} onChanged={reload} />
    <Card title={`Jobs listed by ${name}`} actions={<Button size="sm" onClick={() => setEditing("new")}>List a job</Button>}>
      <p className="mb-3 text-sm text-muted">
        List openings from other employers to bring people to {name}. They show a &ldquo;Listed by {name}&rdquo; badge. Visitors see the basics and are asked to sign up;
        members get the link to apply on the employer&apos;s site. Jobs close after 60 days unless renewed.
      </p>
      <div className="mb-2 flex gap-1 text-sm">
        <Button size="sm" variant={show === "hand" ? "primary" : "secondary"} onClick={() => setShow("hand")}>Added by hand ({data.items.length - fromBoards.length})</Button>
        <Button size="sm" variant={show === "boards" ? "primary" : "secondary"} onClick={() => setShow("boards")}>From career boards ({fromBoards.length})</Button>
      </div>
      <ErrorText error={error} />
      <ul className="divide-y divide-line">
        {items.map((j: any) => {
          const st = STATUS[j.status] ?? { label: j.status, tone: "neutral" };
          return (
            <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/jobs/${j.id}`} className="font-semibold text-brand-700 hover:underline">{j.title}</Link>
                  <span>at <b>{j.employerName}</b></span>
                  <Badge tone={st.tone}>{j.sourceGone && j.status === "finalized" ? "Taken down by employer" : st.label}</Badge>
                </div>
                <div className="mt-0.5 text-muted">
                  {j.locations.map((l: any) => l.name).join(", ")} · {j.status === "open" ? `closes ${fmtDate(j.expiresAt)}` : j.publishedAt ? `published ${fmtDate(j.publishedAt)}` : `created ${fmtDate(j.createdAt)}`}
                  {" · "}<b className="text-ink">{j.applyClicks}</b> went to apply · {j.saves} saved
                </div>
                {j.status === "draft" && j.problems.length > 0 && <div className="mt-1 text-xs text-accent-700">To publish: {j.problems.map((p: any) => p.message.toLowerCase()).join("; ")}</div>}
              </div>
              <div className="flex flex-wrap gap-1">
                {["draft", "open"].includes(j.status) && <Button size="sm" variant="secondary" onClick={() => setEditing(j.id)}>Edit</Button>}
                {j.status === "draft" && <Button size="sm" busy={busy} disabled={j.problems.length > 0} onClick={() => act(j.id, "/publish")}>Publish</Button>}
                {j.status !== "draft" && <Button size="sm" variant="secondary" busy={busy} onClick={() => act(j.id, "/renew")}>{j.status === "open" ? "Renew 60 days" : "Reopen"}</Button>}
                {j.status === "open" && <Button size="sm" variant="secondary" busy={busy} onClick={() => confirm("Close this job? It leaves search.") && act(j.id, "/close", "POST", {})}>Close</Button>}
                <Button size="sm" variant="danger" busy={busy} onClick={() => confirm("Delete this job?") && act(j.id, "", "DELETE")}>Delete</Button>
              </div>
            </li>
          );
        })}
        {!items.length && <Empty>{show === "boards" ? "No jobs from career boards yet." : <>No listed jobs yet. Press &ldquo;List a job&rdquo; to add one.</>}</Empty>}
      </ul>
    </Card>
    </div>
  );
}

function ListedJobEditor({ id, platformName, onDone }: { id: string; platformName: string; onDone: () => void }) {
  const isNew = id === "new";
  const { data } = useApi<any>(isNew ? null : `/admin/platform-jobs/${id}`);
  const { busy, error, run } = useAction();
  if (!isNew && !data) return <Loading />;
  return (
    <Card title={isNew ? `List a job (Listed by ${platformName})` : `Edit: ${data.title}`} actions={<Button size="sm" variant="secondary" onClick={onDone}>Back to list</Button>}>
      {!isNew && data.status === "open" && <div className="mb-3"><Alert>This job is live. Changes show straight away.</Alert></div>}
      <JobForm listed isAgency={false} initial={isNew ? undefined : jobFromApi(data)} busy={busy} error={error}
        submitLabel={isNew ? "Save draft" : "Save changes"}
        onSubmit={(v) => run(async () => {
          if (isNew) await api("/admin/platform-jobs", { body: listedJobBody(v) });
          else await api(`/admin/platform-jobs/${id}`, { method: "PATCH", body: listedJobBody(v) });
          onDone();
        })} />
    </Card>
  );
}
