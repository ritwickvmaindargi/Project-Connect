"use client";
import Link from "next/link";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, ButtonLink, Card, Loading } from "@/components/ui";
import { AppStatus } from "@/components/status";

function Landing() {
  return (
    <div className="space-y-10 py-2">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-50 via-white to-accent-50 px-6 py-12 ring-1 ring-line sm:px-10">
       <div aria-hidden className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand-100/70" />
       <div aria-hidden className="absolute -bottom-20 right-24 h-40 w-40 rounded-full bg-accent-100/70" />
       <div className="relative max-w-2xl space-y-4">
        <p className="inline-flex rounded-full bg-accent-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-accent-700">Verified careers · Transparent hiring</p>
        <h1 className="text-4xl font-semibold leading-tight text-brand-800">Work history your next employer can trust.</h1>
        <p className="text-lg text-muted">Employment is confirmed by the companies themselves. Every job shows its salary range and visa terms. Every application shows where it stands, and never sits unanswered for more than 30 days.</p>
        <div className="flex gap-2"><ButtonLink href="/signup">Join free</ButtonLink><ButtonLink href="/jobs" variant="secondary">Browse jobs</ButtonLink></div>
       </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ["Verified by companies", "Your employer approves your role when you join and when you leave."],
          ["Pay stated up front", "Salary range and visa sponsorship are required on every job."],
          ["Know where you stand", "Applied, Viewed, Shortlisted, Interview: you see each step with its date."],
        ].map(([t, d], i) => (
          <Card key={t} className="border-t-4 border-t-brand-600">
            <span aria-hidden className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-lg text-brand-700">{["✓", "₹", "→"][i]}</span>
            <h2 className="font-semibold text-brand-800">{t}</h2><p className="mt-1 text-sm text-muted">{d}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}

function Dashboard() {
  const { me } = useSession();
  const apps = useApi<any[]>("/me/applications");
  if (!me) return null;
  const active = (apps.data ?? []).filter((a) => ["applied", "viewed", "shortlisted", "interview"].includes(a.status));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-brand-800">Hello, {me.profile.name.split(" ")[0]}</h1>
      {me.applyReadiness.length > 0 && (
        <Alert tone="warn">
          Finish your profile to apply for jobs: {me.applyReadiness.join("; ")}. <Link href="/me" className="underline">Edit profile</Link>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Active applications" actions={<Link href="/applications" className="text-sm text-brand-700 underline">All</Link>}>
          {apps.loading ? <Loading /> : active.length ? (
            <ul className="divide-y divide-line">
              {active.slice(0, 5).map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2 text-sm">
                  <Link href={`/jobs/${a.job.id}`} className="hover:underline">{a.job.title} · {a.job.company.name}</Link>
                  <AppStatus status={a.status} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No active applications. <Link href="/jobs" className="underline">Find jobs</Link></p>}
        </Card>
        <Card title="Your companies">
          {me.memberships.length ? (
            <ul className="space-y-2 text-sm">
              {me.memberships.map((m) => <li key={m.companyId}><Link href={`/companies/${m.companyId}/manage`} className="underline">{m.name}</Link> <span className="text-muted">· {m.role.replace("_", " ")}</span></li>)}
            </ul>
          ) : <p className="text-sm text-muted">Hiring? <Link href="/companies/new" className="underline">Create your company profile</Link> or ask your company&apos;s admin to give you a role.</p>}
        </Card>
      </div>
      <p className="text-sm text-muted">The home feed (diaries, achievements and company blogs) arrives in Phase 2.</p>
    </div>
  );
}

export default function Home() {
  const { me, loading } = useSession();
  if (loading) return <Loading />;
  return me ? <Dashboard /> : <Landing />;
}
