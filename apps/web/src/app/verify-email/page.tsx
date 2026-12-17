"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Alert, ButtonLink, Card } from "@/components/ui";

function Inner() {
  const token = useSearchParams().get("token");
  const { refresh } = useSession();
  const [state, setState] = useState<"working" | "ok" | "bad">("working");
  useEffect(() => {
    if (!token) return setState("bad");
    api("/auth/verify-email", { body: { token } }).then(() => { setState("ok"); refresh(); }).catch(() => setState("bad"));
  }, [token, refresh]);
  return (
    <Card className="mx-auto max-w-md">
      <h1 className="mb-3 text-xl font-semibold text-brand-800">Email verification</h1>
      {state === "working" && <p>Checking your link…</p>}
      {state === "ok" && <div className="space-y-3"><Alert tone="good">Your email is verified.</Alert><ButtonLink href="/me?edit=1">Complete your profile</ButtonLink></div>}
      {state === "bad" && <Alert tone="bad">This link is invalid or has expired. Log in and use Resend to get a new one.</Alert>}
    </Card>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
