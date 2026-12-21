"use client";
import { LABELS } from "@connect/shared";
import { Badge } from "./ui";

export function EntryStatus({ status, exitStatus }: { status: string; exitStatus?: string }) {
  if (exitStatus && exitStatus !== "none" && exitStatus !== "rejected") {
    const tone = exitStatus === "verified" ? "good" : exitStatus === "not_verified" || exitStatus === "disputed" ? "warn" : "info";
    return <Badge tone={tone}>{LABELS.exitStatus[exitStatus as keyof typeof LABELS.exitStatus]}</Badge>;
  }
  const tone = status === "verified" ? "good" : status === "pending" ? "info" : status === "not_verified" ? "warn" : "bad";
  return <Badge tone={tone}>{status === "verified" ? "✓ Verified by company" : LABELS.entryStatus[status as keyof typeof LABELS.entryStatus]}</Badge>;
}

export function AppStatus({ status }: { status: string }) {
  const tone = status === "hired" ? "good" : ["rejected", "expired", "withdrawn", "job_removed", "position_finalized"].includes(status) ? "neutral" : status === "applied" ? "info" : "warn";
  return <Badge tone={tone as any}>{LABELS.applicationStatus[status as keyof typeof LABELS.applicationStatus] ?? status}</Badge>;
}

export const label = (group: keyof typeof LABELS, key?: string | null) => (key ? ((LABELS[group] as any)[key] ?? key) : "");
