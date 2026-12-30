"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { ReportButton } from "./ReportButton";
import { Alert, Avatar, Button, Empty, ErrorText, Loading, PageHeader, cx } from "./ui";

const MESSAGE_MAX = 2000;

interface Person { id: string; name: string; headline: string | null; avatarUrl: string | null }
interface Chat { id: string; lastMessageAt: string; unread: number; other: Person; lastMessage: { body: string; mine: boolean }; canMessage: boolean }
interface Msg { id: string; mine: boolean; body: string; createdAt: string }
interface Thread { other: Person; canMessage: boolean; reason: string | null; messages: Msg[]; hasMore: boolean }

const when = (d: string) => {
  const t = new Date(d);
  const today = new Date().toDateString() === t.toDateString();
  return today ? t.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : t.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};
const dayLabel = (d: string) => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Direct messages (17 Dec): chats list on the left, the open chat on the right. Only mutual followers can message. */
export function Messages({ userId }: { userId?: string }) {
  const { me } = useSession();
  const chats = useApi<Chat[]>(me ? "/messages" : null);
  const [picking, setPicking] = useState(false);
  if (!me) return <Loading />;
  return (
    <div>
      <PageHeader title="Messages" subtitle="Private chats with people you follow who follow you back."
        actions={<Button variant="secondary" onClick={() => setPicking((v) => !v)}>New message</Button>} />
      {picking && <ContactPicker onClose={() => setPicking(false)} />}
      <div className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-lg border border-line bg-white shadow-sm md:grid-cols-[18rem_minmax(0,1fr)]" style={{ minHeight: "32rem" }}>
        <aside className={cx("border-line md:border-r", userId && "hidden md:block")} aria-label="Chats">
          {chats.error && <div className="p-3"><Alert tone="bad">{chats.error.message}</Alert></div>}
          {!chats.data && !chats.error && <Loading />}
          {chats.data && !chats.data.length && <Empty>No chats yet. Use New message to start one.</Empty>}
          <ul className="divide-y divide-line">
            {chats.data?.map((c) => (
              <li key={c.id}>
                <Link href={`/messages/${c.other.id}`} className={cx("flex gap-3 px-3 py-3 hover:bg-canvas", c.other.id === userId && "bg-brand-50")}>
                  <Avatar src={c.other.avatarUrl} name={c.other.name} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cx("truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.other.name}</span>
                      <span className="shrink-0 text-xs text-muted">{when(c.lastMessageAt)}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className={cx("truncate text-sm", c.unread ? "text-ink" : "text-muted")}>{c.lastMessage.mine && "You: "}{c.lastMessage.body}</span>
                      {c.unread > 0 && <span className="shrink-0 rounded-full bg-accent-600 px-1.5 text-[11px] font-semibold leading-5 text-white">{c.unread}</span>}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
        <section className={cx("flex min-h-[32rem] flex-col", !userId && "hidden md:flex")}>
          {userId ? <ChatPane key={userId} userId={userId} onActivity={chats.reload} />
            : <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted">Pick a chat, or start a new one.<br />You can message anyone you follow who follows you back.</div>}
        </section>
      </div>
    </div>
  );
}

function ContactPicker({ onClose }: { onClose: () => void }) {
  const { data, error } = useApi<Person[]>("/messages/contacts");
  const [q, setQ] = useState("");
  const router = useRouter();
  const list = (data ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mb-4 rounded-lg border border-line bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Start a chat</h2>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people who follow you back" aria-label="Search people"
        className="mb-2 w-full rounded-md border border-line px-3 py-2 text-sm" />
      {error && <Alert tone="bad">{error.message}</Alert>}
      {!data && !error && <Loading />}
      {data && !data.length && <Empty>No one yet. You can message people once you follow each other.</Empty>}
      <ul className="max-h-64 divide-y divide-line overflow-y-auto">
        {list.map((p) => (
          <li key={p.id}>
            <button className="flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-canvas" onClick={() => { onClose(); router.push(`/messages/${p.id}`); }}>
              <Avatar src={p.avatarUrl} name={p.name} size={32} />
              <span className="min-w-0"><span className="block text-sm font-medium">{p.name}</span><span className="block truncate text-xs text-muted">{p.headline}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChatPane({ userId, onActivity }: { userId: string; onActivity: () => void }) {
  const [t, setT] = useState<Thread | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState<ApiError | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const lastId = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<Thread>(`/messages/with/${userId}`);
      setT((old) => {
        // Keep older pages already loaded with "Show earlier messages".
        if (!old || !old.messages.length) return r;
        const ids = new Set(r.messages.map((m) => m.id));
        const earlier = old.messages.filter((m) => !ids.has(m.id) && m.createdAt < (r.messages[0]?.createdAt ?? ""));
        return { ...r, messages: [...earlier, ...r.messages], hasMore: earlier.length ? old.hasMore : r.hasMore };
      });
      setErr(null);
      window.dispatchEvent(new Event("connect:messages-read"));
    } catch (e) { setErr(e as ApiError); }
  }, [userId]);

  useEffect(() => { load().then(onActivity); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  // New messages arrive by checking every 5 seconds while the chat is open and the tab is visible.
  useEffect(() => {
    const iv = setInterval(() => { if (document.visibilityState === "visible") load(); }, 5000);
    return () => clearInterval(iv);
  }, [load]);
  useEffect(() => {
    const last = t?.messages.at(-1)?.id ?? null;
    if (last && last !== lastId.current) { lastId.current = last; bottom.current?.scrollIntoView({ block: "end" }); }
  }, [t]);

  const earlier = async () => {
    if (!t?.messages.length) return;
    const r = await api<Thread>(`/messages/with/${userId}?before=${encodeURIComponent(t.messages[0].createdAt)}`);
    setT({ ...t, messages: [...r.messages, ...t.messages], hasMore: r.hasMore });
  };
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setSendErr(null);
    try {
      const m = await api<Msg>(`/messages/with/${userId}`, { body: { body } });
      setText("");
      setT((old) => old && { ...old, messages: [...old.messages, m] });
      onActivity();
    } catch (e) { setSendErr(e as ApiError); }
    finally { setSending(false); }
  };

  if (err) return <div className="p-4"><Alert tone="bad">{err.message}</Alert></div>;
  if (!t) return <Loading />;
  let lastDay = "";
  return (
    <>
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Link href="/messages" className="text-sm text-muted md:hidden" aria-label="Back to chats">←</Link>
        <Avatar src={t.other.avatarUrl} name={t.other.name} size={36} />
        <div className="min-w-0">
          <Link href={`/people/${t.other.id}`} className="block font-medium hover:underline">{t.other.name}</Link>
          {t.other.headline && <div className="truncate text-xs text-muted">{t.other.headline}</div>}
        </div>
      </header>
      <div className="flex-1 space-y-1 overflow-y-auto bg-canvas px-4 py-3" style={{ maxHeight: "28rem" }} aria-live="polite">
        {t.hasMore && <div className="text-center"><Button size="sm" variant="ghost" onClick={earlier}>Show earlier messages</Button></div>}
        {!t.messages.length && <Empty>No messages yet. Say hello.</Empty>}
        {t.messages.map((m) => {
          const day = dayLabel(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <div key={m.id}>
              {showDay && <div className="my-2 text-center text-xs text-muted">{day}</div>}
              <div className={cx("group flex items-end gap-2", m.mine ? "justify-end" : "justify-start")}>
                <div className={cx("max-w-[75%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm shadow-sm", m.mine ? "rounded-br-sm bg-brand-600 text-white" : "rounded-bl-sm bg-white text-ink")}>
                  {m.body}
                  <div className={cx("mt-0.5 text-right text-[10px]", m.mine ? "text-brand-100" : "text-muted")}>{new Date(m.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</div>
                </div>
                {!m.mine && reporting !== m.id && (
                  <button className="invisible text-xs text-muted underline group-hover:visible focus:visible" onClick={() => setReporting(m.id)}>Report</button>
                )}
              </div>
              {reporting === m.id && <div className="mt-1 max-w-md"><ReportButton targetType="message" targetId={m.id} /></div>}
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <footer className="border-t border-line p-3">
        {t.canMessage ? (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <ErrorText error={sendErr} />
            <div className="flex items-end gap-2">
              <textarea value={text} maxLength={MESSAGE_MAX} rows={2} placeholder={`Message ${t.other.name.split(" ")[0]}`} aria-label="Message"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                className="flex-1 resize-none rounded-md border border-line px-3 py-2 text-sm" />
              <Button type="submit" busy={sending} disabled={!text.trim()}>Send</Button>
            </div>
            <p className="text-xs text-muted">Enter to send, Shift+Enter for a new line.{text.length > MESSAGE_MAX - 200 && ` ${MESSAGE_MAX - text.length} characters left.`}</p>
          </form>
        ) : <Alert tone="warn">{t.reason ?? "You can't message this person."} {t.reason?.includes("both follow") && "Earlier messages stay here."}</Alert>}
      </footer>
    </>
  );
}
