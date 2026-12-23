"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Button, Card, ErrorText } from "@/components/ui";

interface Alerts { email: boolean; roles: { id: number; name: string }[]; locations: { id: number; name: string }[]; missing: ("email" | "age" | "role" | "location")[] }
const TODO: Record<Alerts["missing"][number], string> = { email: "verify your email", age: "confirm you are 18 or over", role: "choose a role from the list", location: "add your city" };
const names = (l: { name: string }[]) => [...new Set(l.map((x) => x.name))].join(", ");
const joined = (s: string[]) => (s.length > 1 ? `${s.slice(0, -1).join(", ")} and ${s.at(-1)}` : s[0]);

/** Jobs page: what the member's daily job alert email matches, with an on/off button (23 Dec). */
export function JobAlertsCard() {
  const { data, setData } = useApi<Alerts>("/me/job-alerts");
  const { busy, error, run } = useAction();
  if (!data) return null;
  const toggle = () => run(async () => { await api("/me/job-alerts", { method: "PUT", body: { email: !data.email } }); setData({ ...data, email: !data.email }); });
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="font-semibold">Job alerts by email: {data.email ? "on" : "off"}</p>
          {!data.email ? <p className="text-muted">Get one email a day when new jobs match your role and city.</p>
            : data.missing.length ? <p className="text-muted">To start getting them, {joined(data.missing.map((m) => TODO[m]))} <Link href="/me?edit=1" className="underline">on your profile</Link>.</p>
            : <p className="text-muted">New jobs for <b>{names(data.roles)}</b> in <b>{names(data.locations)}</b> or remote, at most once a day. <Link href="/me?edit=1" className="underline">Change role or city</Link></p>}
        </div>
        <Button size="sm" variant={data.email ? "secondary" : "primary"} busy={busy} onClick={toggle}>{data.email ? "Turn off" : "Turn on"}</Button>
      </div>
      <ErrorText error={error} />
    </Card>
  );
}
