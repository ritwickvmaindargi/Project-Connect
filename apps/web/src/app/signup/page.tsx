"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CAREER_STAGES, CAREER_STAGE_LABELS } from "@connect/shared";
import { api, safeNext } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Button, Card, Checkbox, ErrorText, Field, TextInput } from "@/components/ui";

export default function Signup() {
  const router = useRouter();
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ name: "", email: "", password: "", careerStage: "working", confirmAge16: false, acceptTerms: false });
  const fe = error?.fields ?? {};
  // Keep ?next= (e.g. back to a job) when switching to the log-in page.
  const [loginHref, setLoginHref] = useState("/login");
  useEffect(() => { const n = safeNext(); if (n) setLoginHref(`/login?next=${encodeURIComponent(n)}`); }, []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api("/auth/signup", { body: f });
      await refresh();
      router.push(safeNext() ?? "/me?welcome=1");
    });
  };
  return (
    <div className="mx-auto max-w-md">
      <Card>
        <h1 className="mb-1 text-xl font-semibold text-brand-800">Join Connect</h1>
        <p className="mb-4 text-sm text-muted">For professionals in IT, marketing, HR, finance, sales and more. Companies join through their employees.</p>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <TextInput label="Full name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={fe.name} autoComplete="name" required />
          <TextInput label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={fe.email} autoComplete="email" required />
          <TextInput label="Password" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} error={fe.password} hint="At least 10 characters" autoComplete="new-password" required />
          <Field label="I am a">
            {() => (
              <div className="flex gap-4 text-sm">
                {CAREER_STAGES.map((v) => [v, CAREER_STAGE_LABELS[v]]).map(([v, l]) => (
                  <label key={v} className="flex items-center gap-2">
                    <input type="radio" name="stage" checked={f.careerStage === v} onChange={() => setF({ ...f, careerStage: v })} /> {l}
                  </label>
                ))}
              </div>
            )}
          </Field>
          <Checkbox label="I am 16 or over" checked={f.confirmAge16} onChange={(e) => setF({ ...f, confirmAge16: e.target.checked })} />
          <Checkbox label={<>I accept the <Link href="/terms" className="underline">terms</Link> and <Link href="/privacy" className="underline">privacy policy</Link></>} checked={f.acceptTerms} onChange={(e) => setF({ ...f, acceptTerms: e.target.checked })} />
          <ErrorText error={error} />
          <Button type="submit" busy={busy} className="w-full">Create account</Button>
        </form>
        <p className="mt-4 text-center text-sm text-muted">Already a member? <Link href={loginHref} className="text-brand-700 underline">Log in</Link></p>
        <p className="mt-2 text-center text-xs text-muted">Freelancer and individual recruiter accounts are not supported. Recruiters join as members of a verified company or agency.</p>
      </Card>
    </div>
  );
}
