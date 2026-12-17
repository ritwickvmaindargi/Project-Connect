"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { CelebrationTag } from "@/components/Celebration";
import { Alert, Button, Card, Empty, Loading, PageHeader, cx } from "@/components/ui";

export default function Notifications() {
  const { data, error, reload } = useApi<any[]>("/notifications");
  const { refresh } = useSession();
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <Loading />;
  const markAll = async () => { await api("/notifications/read-all", { method: "POST" }); reload(); refresh(); };
  const open = async (n: any) => { if (!n.readAt) { await api(`/notifications/${n.id}/read`, { method: "POST" }); refresh(); } };
  return (
    <div>
      <PageHeader title="Notifications" actions={<><Button variant="secondary" onClick={markAll}>Mark all read</Button><Link href="/settings" className="self-center text-sm underline">Preferences</Link></>} />
      <Card>
        <ul className="divide-y divide-line">
          {data.map((n) => (
            <li key={n.id} className={cx("py-3 text-sm", !n.readAt && "font-medium", n.celebrate && "-mx-3 my-1 rounded-lg border-l-4 border-accent-600 bg-accent-50 px-3")}>
              {n.celebrate && <div className="mb-1"><CelebrationTag kind={n.celebrate} /></div>}
              {n.link ? <Link href={n.link} onClick={() => open(n)} className="hover:underline">{n.text}</Link> : <span>{n.text}</span>}
              <div className="text-xs font-normal text-muted">{new Date(n.createdAt).toLocaleString("en-IN")}</div>
            </li>
          ))}
          {!data.length && <Empty>Nothing yet.</Empty>}
        </ul>
      </Card>
    </div>
  );
}
