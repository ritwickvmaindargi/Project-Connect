"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CAREER_STAGES, CAREER_STAGE_LABELS } from "@connect/shared";
import { api, safeNext } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Avatar, Button, Card, Checkbox, ErrorText, Field, TextInput } from "@/components/ui";
import { clearDraft, CvPickButton, type Draft, draftCounts, LinkedInButton, LinkedInPdfHelp, readCvFile, saveDraft, useLinkedInEnabled } from "@/components/cv-import";

export default function Signup() {
  const router = useRouter();
  const { me, refresh } = useSession();
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ name: "", email: "", password: "", careerStage: "working", confirmAge18: false, acceptTerms: false });
  const fe = error?.fields ?? {};
  // Keep ?next= (e.g. back to a job) when switching to the log-in page.
  const [loginHref, setLoginHref] = useState("/login");
  useEffect(() => { const n = safeNext(); if (n) setLoginHref(`/login?next=${encodeURIComponent(n)}`); }, []);
  // Invite a friend: /signup?invite=CODE shows who invited you and sends the code with the sign-up.
  const [invite, setInvite] = useState<{ code: string; inviter: { name: string; headline: string | null; avatarUrl: string | null } | null } | null>(null);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("invite");
    if (!code || !/^[A-Za-z0-9_-]{6,40}$/.test(code)) return;
    setInvite({ code, inviter: null });
    api<{ inviter: { name: string; headline: string | null; avatarUrl: string | null } }>(`/invite-links/${code}`)
      .then((r) => setInvite({ code, inviter: r.inviter }))
      .catch(() => setInvite(null)); // a turned-off or unknown link: sign up as normal
  }, []);
  // Already a member: an invite link just opens the home page.
  useEffect(() => { if (me && invite) router.replace("/"); }, [me, invite, router]);
  // 21 Dec: sign up with LinkedIn or with a CV.
  const linkedinOn = useLinkedInEnabled();
  const [li, setLi] = useState<{ token: string; name: string; email: string; pictureUrl: string | null } | null>(null);
  const [liError, setLiError] = useState<string | null>(null);
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("linkedin");
    if (!token) return;
    api<{ name: string; email: string; pictureUrl: string | null }>(`/auth/linkedin/pending/${encodeURIComponent(token)}`)
      .then((p) => setLi({ token, ...p }))
      .catch((e) => setLiError(e.message));
  }, []);
  const [cv, setCv] = useState<Draft | null>(null);
  const [cvBusy, setCvBusy] = useState(false);
  const [cvError, setCvError] = useState<string | null>(null);
  const pickCv = async (file: File) => {
    setCvBusy(true);
    setCvError(null);
    try {
      const d = await readCvFile(file);
      setCv(d);
      setF((x) => ({ ...x, name: x.name || d.name || "", email: x.email || d.email || "" }));
    } catch (e: any) {
      setCvError(e?.message ?? "We could not read that file");
    } finally {
      setCvBusy(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const inviteCode = invite?.inviter ? { inviteCode: invite.code } : {};
      if (li) {
        await api("/auth/linkedin/complete", { body: { token: li.token, careerStage: f.careerStage, confirmAge18: f.confirmAge18, acceptTerms: f.acceptTerms, ...inviteCode } });
        await refresh();
        router.push(safeNext() ?? "/me/import?from=linkedin");
        return;
      }
      await api("/auth/signup", { body: { ...f, ...inviteCode } });
      await refresh();
      if (cv) { saveDraft(cv); router.push("/me/import"); return; }
      clearDraft();
      router.push(safeNext() ?? "/me?welcome=1");
    });
  };
  return (
    <div className="mx-auto max-w-md">
      {invite?.inviter && (
        <div className="mb-4 flex items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 ring-1 ring-brand-100" role="status">
          <Avatar src={invite.inviter.avatarUrl} name={invite.inviter.name} size={44} />
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-brand-800">{invite.inviter.name} invited you to Cohort</p>
            {invite.inviter.headline && <p className="truncate text-muted">{invite.inviter.headline}</p>}
            <p className="text-xs text-muted">You&apos;ll follow {invite.inviter.name.split(" ")[0]} when you join.</p>
          </div>
        </div>
      )}
      <Card>
        <h1 className="mb-1 text-xl font-semibold text-brand-800">Join Cohort</h1>
        <p className="mb-4 text-sm text-muted">For professionals in IT, marketing, HR, finance, sales and more. Companies join through their employees.</p>
        {liError && <div className="mb-4"><Alert tone="warn">{liError}</Alert></div>}
        {!li && (
          <div className="mb-4 space-y-2">
            {linkedinOn && <LinkedInButton>Continue with LinkedIn</LinkedInButton>}
            {!cv ? (
              <>
                <CvPickButton onPick={pickCv} busy={cvBusy}>Sign up with your CV or LinkedIn PDF</CvPickButton>
                {cvError && <p role="alert" className="text-sm text-red-700">{cvError}</p>}
                <LinkedInPdfHelp />
              </>
            ) : (
              <Alert tone="good">
                From your {cv.source === "linkedin_pdf" ? "LinkedIn PDF" : "CV"} we found {draftCounts(cv) || "your details"}. Add a password below; next you&apos;ll check everything before it goes on your profile.
                {" "}<button type="button" className="underline" onClick={() => setCv(null)}>Remove</button>
              </Alert>
            )}
            <p className="pt-1 text-center text-xs text-muted">or sign up with your email</p>
          </div>
        )}
        <form onSubmit={submit} className="space-y-4" noValidate>
          {li ? (
            <div className="flex items-center gap-3 rounded-md bg-canvas px-3 py-2">
              <Avatar src={li.pictureUrl} name={li.name} size={44} />
              <div className="text-sm"><p className="font-semibold">{li.name}</p><p className="text-muted">{li.email} · from LinkedIn</p></div>
            </div>
          ) : (
            <>
              <TextInput label="Full name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={fe.name} autoComplete="name" required />
              <TextInput label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={fe.email} autoComplete="email" required />
              <TextInput label="Password" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} error={fe.password} hint="At least 10 characters" autoComplete="new-password" required />
            </>
          )}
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
          <Checkbox label={"I am 18 or over"} checked={f.confirmAge18} onChange={(e) => setF({ ...f, confirmAge18: e.target.checked })} />
          <Checkbox label={<>I accept the <Link href="/terms" className="underline">terms</Link> and <Link href="/privacy" className="underline">privacy policy</Link></>} checked={f.acceptTerms} onChange={(e) => setF({ ...f, acceptTerms: e.target.checked })} />
          <ErrorText error={error} />
          <Button type="submit" busy={busy} className="w-full">{li ? "Join with LinkedIn" : "Create account"}</Button>
        </form>
        <p className="mt-4 text-center text-sm text-muted">Already a member? <Link href={loginHref} className="text-brand-700 underline">Log in</Link></p>
        <p className="mt-2 text-center text-xs text-muted">Freelancer and individual recruiter accounts are not supported. Recruiters join as members of a verified company or agency.</p>
      </Card>
    </div>
  );
}
