"use client";
import Link from "next/link";
import { fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Alert, Avatar, Card, Empty, Loading, PageHeader } from "@/components/ui";
import { VisitChoice, viewCount, type ProfileViews } from "@/components/profile-views";

/** Who viewed your profile (26 Dec). */
export default function Viewers() {
  const { me, loading } = useSession();
  const { data, error, reload } = useApi<ProfileViews>(me ? "/me/profile-views" : null);
  if (loading) return <Loading />;
  if (!me) return <Alert>Please <Link href="/login" className="underline">log in</Link> to see who viewed your profile.</Alert>;
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <Loading />;
  return (
    <div className="space-y-4">
      <PageHeader title="Who viewed your profile" subtitle={data.total ? viewCount(data) : `Visits from the last ${data.days} days appear here`} />
      {!data.showMyVisits && (
        <Card title="See who they are">
          <p className="mb-3 text-sm text-muted">Names are shared both ways: you see who viewed your profile when members can also see your visits to theirs.{data.showMyVisits === false && " Your visits are private now."}</p>
          {data.showMyVisits === null ? <VisitChoice onChosen={reload} /> : <Link href="/settings#profile-visits" className="text-sm text-brand-700 underline">Change this in Settings</Link>}
        </Card>
      )}
      {data.showMyVisits && (
        <Card>
          {!data.viewers.length ? <Empty>No visits to show yet.</Empty> : (
            <ul className="divide-y divide-line">
              {data.viewers.map((v) => (
                <li key={v.id} className="flex items-center gap-3 py-3">
                  <Avatar src={v.avatarUrl} name={v.name} size={44} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/people/${v.id}`} className="font-medium hover:underline">{v.name}</Link>
                    <p className="truncate text-sm text-muted">{v.headline ?? v.role}</p>
                  </div>
                  <span className="shrink-0 text-xs text-muted">{fmtDate(v.viewedAt)}</span>
                </li>
              ))}
            </ul>
          )}
          {data.total > data.viewers.length && <p className="mt-2 text-xs text-muted">Showing the latest {data.viewers.length}.</p>}
        </Card>
      )}
      <p className="text-xs text-muted">Only signed-in members who chose to show their visits are counted. Each person appears once, with the date of their latest visit.</p>
    </div>
  );
}
