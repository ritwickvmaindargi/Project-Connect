"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { Alert, Button, ButtonLink, Card, ErrorText, TextInput } from "@/components/ui";

function Inner() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Card className="mx-auto max-w-md">
      <h1 className="mb-4 text-xl font-semibold text-brand-800">Choose a new password</h1>
      {done ? <div className="space-y-3"><Alert tone="good">Password changed. All other sessions were signed out.</Alert><ButtonLink href="/login">Log in</ButtonLink></div> : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/auth/reset-password", { body: { token, password } }); setDone(true); }); }}>
          <TextInput label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 10 characters" autoComplete="new-password" />
          <ErrorText error={error} />
          <Button busy={busy} type="submit">Save password</Button>
        </form>
      )}
    </Card>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
