"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { Alert, Button, ErrorText, Select, TextArea } from "./ui";

/** MOD-01 / MOD-03: report or flag impersonation. */
export function ReportButton({ targetType, targetId }: { targetType: "user" | "company" | "job" | "post" | "comment" | "message"; targetId: string }) {
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [f, setF] = useState({ reason: "spam", details: "" });
  const { busy, error, run } = useAction();
  if (!me || isStaff(me) || me.account.id === targetId) return null;
  if (done) return <Alert tone="good">Thanks. Our moderators will review this.</Alert>;
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Report</Button>;
  return (
    <div className="space-y-2 rounded-md border border-line p-3">
      <Select label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}
        options={["harassment", "defamation", "discrimination", "spam", "fake", "impersonation", "other"].map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) }))} />
      <TextArea label="Details (optional)" value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} />
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button size="sm" busy={busy} onClick={() => run(async () => {
          await api("/reports", { body: { targetType, targetId, reason: f.reason, kind: f.reason === "impersonation" ? "impersonation" : "report", details: f.details || null } });
          setDone(true);
        })}>Send report</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}

export function FollowButton({ targetType, targetId, following, onChange }: { targetType: "user" | "company"; targetId: string; following: boolean; onChange: () => void }) {
  const { me } = useSession();
  const { busy, error, run } = useAction();
  if (!me || isStaff(me) || me.account.id === targetId) return null;
  return (
    <span>
      <Button size="sm" variant={following ? "secondary" : "primary"} busy={busy} onClick={() => run(async () => {
        if (following) await api(`/follows/${targetType}/${targetId}`, { method: "DELETE" });
        else await api("/follows", { body: { targetType, targetId } });
        onChange();
      })}>{following ? "Following" : "Follow"}</Button>
      {error && <span className="ml-2 text-xs text-red-700">{error.message}</span>}
    </span>
  );
}

export function BlockButton({ targetType, targetId, onDone }: { targetType: "user" | "company"; targetId: string; onDone?: () => void }) {
  const { me } = useSession();
  const { busy, run } = useAction();
  if (!me || isStaff(me) || me.account.id === targetId) return null;
  return (
    <span className="inline-flex gap-1">
      <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api("/blocks", { body: { targetType, targetId, kind: "mute" } }); onDone?.(); })}>Mute</Button>
      <Button size="sm" variant="ghost" busy={busy} onClick={() => confirm("Block? This also removes follows between you.") && run(async () => { await api("/blocks", { body: { targetType, targetId, kind: "block" } }); onDone?.(); })}>Block</Button>
    </span>
  );
}
