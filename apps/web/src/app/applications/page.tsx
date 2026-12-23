"use client";
import Link from "next/link";
import { fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Alert, Card, Empty, Loading, PageHeader } from "@/components/ui";
import { ReferredTag } from "@/components/referrals";
import { AppStatus, label } from "@/components/status";
import { RejectionNote } from "@/components/rejection";

export default function MyApplications() {
  const { data, error } = useApi<any[]>("/me/applications");
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <Loading />;
  return (
    <div>
      <PageHeader title="My applications" subtitle={<>Only you and the hiring company's recruiters can see these. Applications without a decision expire after 30 days. <Link href="/jobs" className="underline">Back to jobs</Link></>} />
      <Card>
        <ul className="divide-y divide-line">
          {data.map((a) => (
            <li key={a.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link href={`/jobs/${a.job.id}`} className="font-medium underline">{a.job.title}</Link> <span className="text-sm text-muted">· {a.job.company.name}</span> {a.referral && <ReferredTag name={a.referral.by.name} />}
                  <div className="text-xs text-muted">{a.timeline.map((t: any) => `${label("applicationStatus", t.status)} ${fmtDate(t.at)}`).join(" → ")}</div>
                </div>
                <AppStatus status={a.status} />
              </div>
              <RejectionNote rejection={a.rejection} />
            </li>
          ))}
          {!data.length && <Empty>You have not applied to any jobs yet. <Link href="/jobs" className="underline">Find jobs</Link></Empty>}
        </ul>
      </Card>
    </div>
  );
}
