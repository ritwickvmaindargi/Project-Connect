"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, safeNext } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Button, Card, ErrorText, TextInput } from "@/components/ui";

export default function Login() {
  const router = useRouter();
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ email: "", password: "" });
  return (
    <div className="mx-auto max-w-md">
      <Card>
        <h1 className="mb-4 text-xl font-semibold text-brand-800">Log in</h1>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/auth/login", { body: f }); await refresh(); router.push(safeNext() ?? "/"); }); }}>
          <TextInput label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" />
          <TextInput label="Password" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" />
          <ErrorText error={error} />
          <Button type="submit" busy={busy} className="w-full">Log in</Button>
        </form>
        <div className="mt-4 flex justify-between text-sm">
          <Link href="/forgot-password" className="text-brand-700 underline">Forgot password?</Link>
          <Link href="/signup" className="text-brand-700 underline">Create an account</Link>
        </div>
        <p className="mt-4 text-xs text-muted">Google sign-in is wired in the API and appears here once a Google client ID is configured.</p>
      </Card>
    </div>
  );
}
