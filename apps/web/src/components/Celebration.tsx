"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CELEBRATIONS, type CelebrationKind } from "@connect/shared";
import { api } from "@/lib/api";
import { isStaff, useSession } from "@/lib/session";
import { Button, cx } from "./ui";

interface Pending { id: string; text: string; link: string | null; celebrate: CelebrationKind }

const COLOURS = ["#0f766e", "#d97706", "#14b8a6", "#f59e0b", "#115e59", "#fbbf24", "#2dd4bf"];

function Confetti() {
  // Fixed random layout per mount so pieces don't jump on re-render.
  const pieces = useMemo(() => Array.from({ length: 70 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.8, duration: 2.2 + Math.random() * 1.8,
    colour: COLOURS[i % COLOURS.length], rotate: Math.random() * 360, round: i % 4 === 0,
  })), []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {pieces.map((p, i) => (
        <span key={i} className="confetti-piece" style={{ left: `${p.left}%`, background: p.colour, animationDelay: `${p.delay}s`, animationDuration: `${p.duration}s`,
          rotate: `${p.rotate}deg`, borderRadius: p.round ? "9999px" : undefined, height: p.round ? 8 : undefined }} />
      ))}
    </div>
  );
}

/** Highlighted label used on celebratory items in the Notifications list. */
export function CelebrationTag({ kind }: { kind: CelebrationKind }) {
  const c = CELEBRATIONS[kind];
  if (!c) return null;
  return <span className="inline-flex items-center gap-1 rounded-full bg-accent-100 px-2 py-0.5 text-xs font-semibold text-accent-700"><span aria-hidden>{c.emoji}</span>{c.title}</span>;
}

/**
 * One-time "Congratulations" pop-up for good-news milestones: course passed, certification added,
 * shortlisted, interview, hired, role verified. Checked on each page change for signed-in members.
 */
export function CelebrationPopup() {
  const { me, refresh } = useSession();
  const path = usePathname();
  const [pending, setPending] = useState<Pending | null>(null);
  const member = !!me && !isStaff(me);

  useEffect(() => {
    if (!member || pending) return;
    let live = true;
    api<Pending | null>("/notifications/celebration").then((n) => { if (live && n && CELEBRATIONS[n.celebrate]) setPending(n); }).catch(() => {});
    return () => { live = false; };
    // Re-check when the page changes or a new notification arrives.
  }, [member, path, me?.unreadNotifications]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pending) return null;
  const c = CELEBRATIONS[pending.celebrate];
  const shown = () => api(`/notifications/${pending.id}/celebrated`, { method: "POST" }).catch(() => {});
  const close = () => { shown(); setPending(null); };
  const view = async () => {
    await shown();
    await api(`/notifications/${pending.id}/read`, { method: "POST" }).catch(() => {});
    setPending(null);
    refresh();
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="celebrate-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={close}>
      <Confetti />
      <div className="celebrate-pop relative w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div aria-hidden className="mx-auto mb-4 grid h-20 w-20 place-items-center rounded-full bg-accent-50 text-5xl ring-4 ring-accent-100">{c.emoji}</div>
        <p className="text-sm font-semibold uppercase tracking-wide text-accent-700">Congratulations{me?.profile?.name ? `, ${me.profile.name.split(" ")[0]}` : ""}!</p>
        <h2 id="celebrate-title" className="mt-1 text-2xl font-bold text-brand-800">{c.title}</h2>
        <p className="mt-3 text-sm text-ink">{pending.text}</p>
        <div className={cx("mt-6 flex justify-center gap-2")}>
          {pending.link && <Link href={pending.link} onClick={view} className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">Take a look</Link>}
          <Button variant="secondary" onClick={close}>Close</Button>
        </div>
      </div>
    </div>
  );
}
