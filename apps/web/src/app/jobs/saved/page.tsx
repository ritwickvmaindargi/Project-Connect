"use client";
import Link from "next/link";
import { fmtDate, salaryText } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Badge, Card, Empty, Loading, PageHeader, VerifiedBadge, ListedByBadge } from "@/components/ui";
import { label } from "@/components/status";
import { SkillFitBadge } from "@/components/SkillFit";
import { SaveJobButton } from "@/components/SaveJobButton";

/** Saved jobs (SRCH-05). Closed jobs stay in the list, marked, until removed. */
export default function SavedJobs() {
  const { me, loading } = useSession();
  const { data, reload } = useApi<any[]>(me ? "/me/saved-jobs" : null);
  if (loading) return <Loading />;
  if (!me) return <Alert>Please <Link href="/login" className="underline">log in</Link>.</Alert>;
  return (
    <div className="space-y-4">
      <PageHeader title="Saved jobs" subtitle={<><Link href="/jobs" className="underline">Back to job search</Link> · <Link href="/applications" className="underline">My applications</Link></>} />
      {!data ? <Loading /> : data.map((j) => (
        <Card key={j.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <Link href={`/jobs/${j.id}`} className="text-lg font-semibold text-brand-700 hover:underline">{j.title}</Link>
              {j.listedByPlatform
                ? <div className="flex items-center gap-2 text-sm"><span className="font-medium">{j.employerName}</span> <ListedByBadge name={j.company.name} /></div>
                : <div className="flex items-center gap-2 text-sm"><Link href={`/companies/${j.company.id}`} className="underline">{j.company.name}</Link> <VerifiedBadge verified={j.company.verified} /></div>}
            </div>
            <div className="flex items-center gap-2">
              {j.status !== "open" && <Badge tone="warn">{label("jobStatus", j.status)}</Badge>}
              {j.applied && <Badge tone="good">{j.listedByPlatform ? "Went to apply" : "Applied"}</Badge>}
              <SaveJobButton size="sm" jobId={j.id} saved onChange={(on) => !on && reload()} />
            </div>
          </div>
          <p className="mt-1 text-sm">{j.salary.min == null && j.listedByPlatform ? "Salary not disclosed" : salaryText(j.salary)} · {j.locations.map((l: any) => l.name).join(", ")} · {label("workMode", j.workMode)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted"><SkillFitBadge fit={j.viewerFit} /> Saved {fmtDate(j.savedAt)}</p>
        </Card>
      ))}
      {data && !data.length && <Empty>No saved jobs yet. Use ☆ Save on any job to keep it here.</Empty>}
    </div>
  );
}
