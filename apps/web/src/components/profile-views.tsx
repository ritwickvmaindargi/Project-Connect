"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { Avatar, Card } from "@/components/ui";

export interface ProfileViews {
  days: number; total: number;
  viewers: { id: string; name: string; headline: string | null; avatarUrl: string | null; role: string | null; viewedAt: string }[];
}
export const viewCount = (d: ProfileViews) => `${d.total} ${d.total === 1 ? "person" : "people"} viewed your profile in the last ${d.days} days`;

/** On someone else's profile: records the visit, so its owner sees who came by. */
export function ProfileVisit({ id }: { id: string }) {
  const { me } = useSession();
  const visitor = me && !isStaff(me) && me.account.id !== id ? me.account.id : null;
  useEffect(() => { if (visitor) api(`/users/${id}/view`, { method: "POST" }).catch(() => {}); }, [visitor, id]);
  return null;
}

/** Shown once, on any page, to members who joined before profile visits were shown. It informs; there is nothing to choose (PV2). */
export function ProfileViewsNotice() {
  const { me } = useSession();
  const [closed, setClosed] = useState(false);
  const show = !!me?.profileViewsNotice;
  useEffect(() => { if (show) api("/me/profile-views/notice-shown", { method: "POST" }).catch(() => {}); }, [show]);
  if (!show || closed) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-brand-50 px-4 py-2 text-center text-sm text-brand-800" role="status">
      <span>New: members can see who viewed their profile. When you open someone&apos;s profile, they see your name, photo, headline and the date. <Link href="/privacy#see" className="underline">Privacy policy</Link></span>
      <button className="font-medium underline" onClick={() => setClosed(true)}>OK</button>
    </div>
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
