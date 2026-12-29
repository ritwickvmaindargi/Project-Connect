"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { GoogleListingCard } from "@/components/google-listing";
import { TopicPicker } from "@/components/topic-picker";
import { useTaxonomy } from "@/lib/taxonomy";
import { isStaff, useSession } from "@/lib/session";
import { Alert, Button, Card, ErrorText, Loading, PageHeader, TextInput } from "@/components/ui";

const nice = (t: string) => t.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function Prefs() {
  const { data, setData } = useApi<any[]>("/me/notification-prefs");
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  if (!data) return <Loading />;
  const toggle = (i: number, k: "inApp" | "email" | "push") => { setSaved(false); setData(data.map((p, j) => (j === i ? { ...p, [k]: !p[k] } : p))); };
  return (
    <Card title="Notifications">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted"><th className="py-1">Event</th><th>In-app</th><th>Email</th><th>Push (mobile, coming soon)</th></tr></thead>
          <tbody>
            {data.map((p, i) => (
              <tr key={p.type} className="border-t border-line">
                <td className="py-1.5">{nice(p.type)}</td>
                {(["inApp", "email", "push"] as const).map((k) => <td key={k}><input type="checkbox" aria-label={`${nice(p.type)} ${k}`} checked={p[k]} onChange={() => toggle(i, k)} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button busy={busy} onClick={() => run(async () => { await api("/me/notification-prefs", { method: "PUT", body: { prefs: data } }); setSaved(true); })}>Save</Button>
        {saved && <span className="text-sm text-green-700">Saved</span>}
      </div>
      <ErrorText error={error} />
    </Card>
  );
}

function Security() {
  const sessions = useApi<any[]>("/auth/sessions");
  const [f, setF] = useState({ currentPassword: "", newPassword: "" });
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Card title="Password and sessions">
      <div className="flex flex-wrap items-end gap-2">
        <TextInput label="Current password" type="password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} autoComplete="current-password" />
        <TextInput label="New password" type="password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} autoComplete="new-password" />
        <Button busy={busy} onClick={() => run(async () => { await api("/auth/change-password", { body: f }); setDone(true); sessions.reload(); })}>Change password</Button>
      </div>
      {done && <Alert tone="good">Password changed. Other sessions were signed out.</Alert>}
      <ErrorText error={error} />
      <h3 className="mt-5 mb-2 text-sm font-semibold">Signed-in sessions</h3>
      <ul className="text-sm">
        {(sessions.data ?? []).map((s) => <li key={s.id} className="py-1">{s.current ? "This device" : (s.userAgent ?? "Unknown device").slice(0, 80)} · last active {new Date(s.lastSeenAt).toLocaleString("en-IN")}</li>)}
      </ul>
      <Button size="sm" variant="secondary" className="mt-2" onClick={() => api("/auth/sessions/revoke-others", { method: "POST" }).then(sessions.reload)}>Sign out other sessions</Button>
    </Card>
  );
}

function Data() {
  const router = useRouter();
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  return (
    <Card title="Your data">
      <p className="mb-3 text-sm text-muted">Download everything we hold about you, or delete your account. Deleting removes your profile, follows, company roles and the messages you sent, withdraws active applications, and keeps only anonymised records the hiring companies need.</p>
      <div className="flex gap-2">
        <a href="/api/me/export" className="inline-flex items-center rounded-md border border-line bg-white px-4 py-2 text-sm font-medium hover:bg-canvas">Download my data</a>
        <Button variant="danger" busy={busy} onClick={() => confirm("Delete your account permanently?") && run(async () => { await api("/me", { method: "DELETE" }); await refresh(); router.push("/"); })}>Delete account</Button>
      </div>
      <div className="mt-2"><ErrorText error={error} /></div>
    </Card>
  );
}

/** FEED-02: muted topics are hidden from the Following and Explore feeds. */
function Topics() {
  const tax = useTaxonomy();
  const { data, reload } = useApi<{ id: number; name: string }[]>("/me/topic-mutes");
  const { run } = useAction();
  if (!tax || !data) return <Loading />;
  const muted = new Set(data.map((t) => t.id));
  const set = (id: number, mute: boolean) => run(async () => { await api(`/me/topic-mutes/${id}`, { method: mute ? "PUT" : "DELETE" }); reload(); });
  return (
    <div id="topics">
      <Card title="Muted topics">
        <p className="mb-3 text-sm text-muted">Posts in muted topics are hidden from your feed.</p>
        <TopicPicker topics={tax.topics.filter((t) => !muted.has(t.id))} topicId="" onChange={(id) => id && set(Number(id), true)} placeholder="Mute a topic…" />
        {data.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {data.map((t) => (
              <button key={t.id} type="button" aria-label={`Unmute ${t.name}`} onClick={() => set(t.id, false)}
                className="rounded-full border border-line bg-gray-100 px-3 py-1 text-sm text-muted hover:bg-canvas">
                {t.name} <span aria-hidden>×</span>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export default function Settings() {
  const { me, loading } = useSession();
  if (loading) return <Loading />;
  if (!me) return <Alert>Please log in.</Alert>;
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle={me.account.email} />
      <Prefs />
      {!isStaff(me) && <GoogleListingCard />}
      {!isStaff(me) && <Topics />}
      <Security />
      {!isStaff(me) && <Data />}
    </div>
  );
}
