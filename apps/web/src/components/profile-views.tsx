"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { Avatar, Button, Card, ErrorText, Loading } from "@/components/ui";

export interface ProfileViews {
  showMyVisits: boolean | null; days: number; total: number;
  viewers: { id: string; name: string; headline: string | null; avatarUrl: string | null; role: string | null; viewedAt: string }[];
}
export const viewCount = (d: ProfileViews) => `${d.total} ${d.total === 1 ? "person" : "people"} viewed your profile in the last ${d.days} days`;
const save = (showMyVisits: boolean) => api("/me/profile-views", { method: "PUT", body: { showMyVisits } });

/** The two answers. Nothing is recorded until one is chosen (PV2), so neither is preselected. */
export function VisitChoice({ onChosen }: { onChosen: (show: boolean) => void }) {
  const { busy, error, run } = useAction();
  const choose = (show: boolean) => run(async () => { await save(show); onChosen(show); });
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" busy={busy} onClick={() => choose(true)}>Show my visits</Button>
        <Button size="sm" variant="secondary" busy={busy} onClick={() => choose(false)}>Keep them private</Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** On someone else's profile: records the visit, and asks once whether visits may be shown. */
export function ProfileVisit({ id, name }: { id: string; name: string }) {
  const { me } = useSession();
  const [ask, setAsk] = useState(false);
  const visitor = me && !isStaff(me) && me.account.id !== id ? me.account.id : null;
  const record = () => api<{ showMyVisits: boolean | null }>(`/users/${id}/view`, { method: "POST" }).then((r) => setAsk(r.showMyVisits === null)).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (visitor) record(); }, [visitor, id]);
  if (!visitor || !ask) return null;
  return (
    <Card title="New: members can see who viewed their profile">
      <p className="mb-3 text-sm text-muted">
        Would you like {name.split(" ")[0]} and other members to see your name when you open their profile? If you show your visits, you can also see who viewed yours.
        If you keep them private, we don&apos;t record them. You can change this in Settings.
      </p>
      <VisitChoice onChosen={(show) => { setAsk(false); if (show) record(); }} />
    </Card>
  );
}

/** Home sidebar. */
export function ProfileViewsCard() {
  const { data } = useApi<ProfileViews>("/me/profile-views");
  if (!data) return null;
  return (
    <Card title="Who viewed your profile" actions={<Link href="/me/viewers" className="text-sm text-brand-700 underline">See all</Link>}>
      {data.viewers.length > 0 && (
        <div className="mb-2 flex gap-1">{data.viewers.slice(0, 5).map((v) => <Link key={v.id} href={`/people/${v.id}`} title={v.name} aria-label={v.name}><Avatar src={v.avatarUrl} name={v.name} size={32} /></Link>)}</div>
      )}
      <p className="text-sm text-muted">{data.total ? `${viewCount(data)}.` : "No visits to show yet."}</p>
    </Card>
  );
}

/** On your own profile. */
export function ProfileViewsLink() {
  const { data } = useApi<ProfileViews>("/me/profile-views");
  if (!data) return null;
  return <Link href="/me/viewers" className="mt-2 inline-block text-sm text-brand-700 underline">{data.total ? viewCount(data) : "Who viewed your profile"}</Link>;
}

/** Settings. */
export function ProfileVisitSettings() {
  const { data, setData } = useApi<ProfileViews>("/me/profile-views");
  const { busy, error, run } = useAction();
  if (!data) return <Loading />;
  const set = (showMyVisits: boolean) => setData({ ...data, showMyVisits });
  const change = (show: boolean) => run(async () => { await save(show); set(show); });
  return (
    <div id="profile-visits">
      <Card title="Your visits to other profiles">
        {data.showMyVisits === null ? (
          <><p className="mb-3 text-sm text-muted">Choose whether members can see your name when you open their profile. Until you choose, your visits are not recorded.</p><VisitChoice onChosen={set} /></>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 max-w-xl text-sm text-muted">
              {data.showMyVisits
                ? <><b className="text-ink">Shown.</b> Members see your name when you open their profile, and you can see who viewed yours. Making visits private also deletes your past ones.</>
                : <><b className="text-ink">Private.</b> Your visits are not recorded. You see how many people viewed your profile, but not who.</>}
            </p>
            <Button size="sm" variant="secondary" busy={busy} onClick={() => change(!data.showMyVisits)}>{data.showMyVisits ? "Keep my visits private" : "Show my visits"}</Button>
          </div>
        )}
        <ErrorText error={error} />
      </Card>
    </div>
  );
}
