"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { Button } from "./ui";

/** Saved jobs (SRCH-05). */
export function SaveJobButton({ jobId, saved, size = "md", onChange }: { jobId: string; saved: boolean; size?: "sm" | "md"; onChange?: (saved: boolean) => void }) {
  const [on, setOn] = useState(saved);
  const { busy, run } = useAction();
  const { me } = useSession();
  if (isStaff(me)) return null;
  return (
    <Button size={size} variant={on ? "secondary" : "ghost"} busy={busy} aria-pressed={on}
      onClick={() => run(async () => { await api(`/me/saved-jobs/${jobId}`, { method: on ? "DELETE" : "PUT" }); setOn(!on); onChange?.(!on); })}>
      {on ? "★ Saved" : "☆ Save"}
    </Button>
  );
}
