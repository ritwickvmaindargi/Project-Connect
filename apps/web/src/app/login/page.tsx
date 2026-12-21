"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, safeNext } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Button, Card, ErrorText, TextInput } from "@/components/ui";
import { LinkedInButton, useLinkedInEnabled } from "@/components/cv-import";

const LINKEDIN_ERRORS: Record<string, string> = {
  cancelled: "LinkedIn sign-in was cancelled.",
  failed: "LinkedIn sign-in did not work. Please try again.",
  suspended: "This account is not active.",
  no_email: "LinkedIn did not share an email address, so we could not sign you in.",
  email_unverified: "An account with this email exists, but LinkedIn has not verified the email. Log in with your password instead.",
  off: "LinkedIn sign-in is not switched on yet.",
};

export default function Login() {
  const router = useRouter();
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ email: "", password: "" });
  const linkedinOn = useLinkedInEnabled();
  const [liError, setLiError] = useState<string | null>(null);
  useEffect(() => { const k = new URLSearchParams(window.location.search).get("linkedin"); if (k) setLiError(LINKEDIN_ERRORS[k] ?? LINKEDIN_ERRORS.failed); }, []);
  return (
    <div className="mx-auto max-w-md">
      <Card>
        <h1 className="mb-4 text-xl font-semibold text-brand-800">Log in</h1>
        {liError && <div className="mb-4"><Alert tone="warn">{liError}</Alert></div>}
        {linkedinOn && <div className="mb-4 space-y-2"><LinkedInButton>Continue with LinkedIn</LinkedInButton><p className="text-center text-xs text-muted">or log in with your email</p></div>}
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
      </Card>
    </div>
  );
}
