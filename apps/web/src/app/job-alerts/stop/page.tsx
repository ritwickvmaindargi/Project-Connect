"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { Alert, Button, ButtonLink, Card } from "@/components/ui";

/** Opened from a job alert email, without signing in. Asks for one click, because mail scanners open links by themselves. */
function Inner() {
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Card className="mx-auto max-w-md">
      <h1 className="mb-3 text-xl font-semibold text-brand-800">Stop job alerts</h1>
      {done ? (
        <div className="space-y-3"><Alert tone="good">Done. We will not email you job alerts any more.</Alert><p className="text-sm text-muted">You can turn them back on from the Jobs page.</p><ButtonLink href="/jobs" variant="secondary">See jobs</ButtonLink></div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">You will no longer get emails about new jobs that match your role and city. Other emails from Cohort stay on.</p>
          <Button busy={busy} onClick={() => run(async () => { await api(`/job-alerts/unsubscribe?token=${encodeURIComponent(token)}`, { method: "POST" }); setDone(true); })}>Stop job alerts</Button>
          {error && <Alert tone="bad">This link did not work. Log in and turn off job alerts on the Jobs page or in Settings.</Alert>}
        </div>
      )}
    </Card>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
