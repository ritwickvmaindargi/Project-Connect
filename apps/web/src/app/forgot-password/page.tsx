"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { Alert, Button, Card, ErrorText, TextInput } from "@/components/ui";

export default function Forgot() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Card className="mx-auto max-w-md">
      <h1 className="mb-4 text-xl font-semibold text-brand-800">Reset your password</h1>
      {sent ? <Alert tone="good">If an account exists for {email}, a reset link is on its way.</Alert> : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/auth/forgot-password", { body: { email } }); setSent(true); }); }}>
          <TextInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <ErrorText error={error} />
          <Button busy={busy} type="submit">Send reset link</Button>
        </form>
      )}
    </Card>
  );
}
