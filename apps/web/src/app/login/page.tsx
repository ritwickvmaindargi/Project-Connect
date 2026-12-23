"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, safeNext } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Button, Card, ErrorText, TextInput } from "@/components/ui";
import { SOCIAL_ERRORS, SocialButtons } from "@/components/social-signin";

export default function Login() {
  const router = useRouter();
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ email: "", password: "" });
  const [socialError, setSocialError] = useState<string | null>(null);
  useEffect(() => { const k = new URLSearchParams(window.location.search).get("social"); if (k) setSocialError(SOCIAL_ERRORS[k] ?? SOCIAL_ERRORS.failed); }, []);
  return (
    <div className="mx-auto max-w-md">
      <Card>
        <h1 className="mb-4 text-xl font-semibold text-brand-800">Log in</h1>
        {socialError && <div className="mb-4"><Alert tone="warn">{socialError}</Alert></div>}
        <SocialButtons or="or log in with your email" />
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/auth/login", { body: f, repeatable: true }); await refresh(); router.push(safeNext() ?? "/"); }); }}>
          <TextInput label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" />
          <TextInput label="Password" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" />
          <ErrorText error={error} />
          <Button type="submit" busy={busy} className="w-full">Log in</Button>
        </form>
        <div className="mt-4 flex justify-between text-sm">
          <Link href="/forgot-password" className="text-brand-700 underline">Forgot password?</Link>
          <Link href="/signup" className="text-brand-700 underline">Create an account</Link>
        </div>
      </Card>
    </div>
  );
}
