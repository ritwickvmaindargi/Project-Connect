"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Button, Checkbox, ErrorText } from "@/components/ui";

/**
 * Ritwick, 21 Dec: Cohort is 18+ only and sign-up confirms it. This box remains for accounts that joined when sign-up
 * was 16+: applying for jobs (and Open to work, interview invitations) needs 18
 * or over. Asked once; after that the session shows `adultConfirmed` and this box is no longer shown.
 */
export function AgeConfirm({ why = "You must be 18 or over to apply for jobs." }: { why?: string }) {
  const { refresh } = useSession();
  const [ok, setOk] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <div className="mt-3 space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
      <p>{why} You only need to confirm this once.</p>
      <Checkbox label="I confirm I am 18 or over" checked={ok} onChange={(e) => setOk(e.target.checked)} />
      <ErrorText error={error} />
      <Button size="sm" busy={busy} disabled={!ok} onClick={() => run(async () => { await api("/me/confirm-age-18", { body: { confirmAge18: true } }); await refresh(); })}>Confirm</Button>
    </div>
  );
}
