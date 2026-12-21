"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CAREER_STAGE_LABELS } from "@connect/shared";
import { useSession, isStaff } from "@/lib/session";
import { Alert, Card, Loading, PageHeader } from "@/components/ui";
import { clearDraft, CvPickButton, type Draft, draftCounts, ImportReview, LinkedInPdfHelp, loadDraft, readCvFile, saveDraft } from "@/components/cv-import";

/** Fill in your profile from a CV or a LinkedIn profile PDF (21 Dec). After sign-up the draft is waiting here. */
export default function ImportPage() {
  return <Suspense fallback={<Loading />}><ImportInner /></Suspense>;
}

function ImportInner() {
  const router = useRouter();
  const { me, loading, refresh } = useSession();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fromLinkedIn, setFromLinkedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(loadDraft());
    setFromLinkedIn(new URLSearchParams(window.location.search).get("from") === "linkedin");
  }, []);
  if (loading || isStaff(me)) return <Loading />;
  if (!me) return <Alert>Please <Link href="/login?next=/me/import" className="underline">log in</Link>.</Alert>;
  const stage = me.profile.careerStage as keyof typeof CAREER_STAGE_LABELS;

  const pick = async (f: File) => {
    setBusy(true);
    setError(null);
    try {
      const d = await readCvFile(f);
      saveDraft(d);
      setDraft(d);
    } catch (e: any) {
      setError(e?.message ?? "We could not read that file");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Fill in your profile from your CV" subtitle="Upload your CV or your LinkedIn profile PDF. We read it, you check everything, and only what you keep is added. We do not keep the file." />
      {fromLinkedIn && !draft && <Alert tone="good">You&apos;re in with LinkedIn. LinkedIn shares only your name, email and photo with other sites, so bring your work history over with your LinkedIn profile PDF or your CV.</Alert>}
      {!draft ? (
        <Card>
          <div className="space-y-3">
            <CvPickButton onPick={pick} busy={busy} variant="primary">Upload CV or LinkedIn PDF</CvPickButton>
            <p className="text-center text-xs text-muted">PDF or Word (.docx), up to 5 MB</p>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <LinkedInPdfHelp />
            <p className="text-center text-sm"><Link href="/me?edit=1" className="text-brand-700 underline">Skip, I&apos;ll fill it in myself</Link></p>
          </div>
        </Card>
      ) : (
        <Card>
          <p className="mb-4 text-sm text-muted">
            From your {draft.source === "linkedin_pdf" ? "LinkedIn profile PDF" : "CV"} we found {draftCounts(draft) || "a little"}. Untick anything you don&apos;t want and fix anything we got wrong.
            {" "}<button type="button" className="text-brand-700 underline" onClick={() => { clearDraft(); setDraft(null); }}>Use a different file</button>
          </p>
          <ImportReview
            draft={draft}
            canAddWork={stage === "working"}
            stageLabel={CAREER_STAGE_LABELS[stage]}
            onCancel={() => { clearDraft(); router.push("/me?edit=1"); }}
            onSaved={async () => { clearDraft(); await refresh(); router.push("/me?edit=1&imported=1"); }}
          />
        </Card>
      )}
    </div>
  );
}
