"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { isStaff, useSession } from "@/lib/session";
import { useEffect, useState } from "react";
import { LogoMark } from "./Logo";
import { Avatar, cx } from "./ui";

function VerifyBanner({ email }: { email: string }) {
  const [sent, setSent] = useState(false);
  return (
    <div className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900" role="status">
      Check your inbox to verify {email}. You need a verified email to follow, apply, or create a company.{" "}
      {sent ? "A new link is on its way." : <button className="underline" onClick={() => api("/auth/resend-verification", { method: "POST" }).then(() => setSent(true))}>Resend</button>}
    </div>
  );
}

function BellIcon({ count }: { count: number }) {
  return (
    <span className="relative flex h-5 items-center">
      <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {count > 0 && <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-accent-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">{count > 99 ? "99+" : count}</span>}
    </span>
  );
}

function ChatIcon({ count }: { count: number }) {
  return (
    <span className="relative flex h-5 items-center">
      <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
      {count > 0 && <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-accent-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">{count > 99 ? "99+" : count}</span>}
    </span>
  );
}

/** Unread chats for the top bar: starts from /me and checks again every 30 seconds while the tab is open. */
function useUnreadChats(enabled: boolean, initial: number) {
  const [n, setN] = useState(initial);
  useEffect(() => setN(initial), [initial]);
  useEffect(() => {
    if (!enabled) return;
    const tick = () => { if (document.visibilityState === "visible") api<{ chats: number }>("/messages/unread").then((r) => setN(r.chats)).catch(() => {}); };
    const t = setInterval(tick, 30000);
    window.addEventListener("connect:messages-read", tick);
    return () => { clearInterval(t); window.removeEventListener("connect:messages-read", tick); };
  }, [enabled]);
  return n;
}

/** Member-only pages: an admin account is sent to the console instead (it has no profile, feed or applications). */
const MEMBER_ONLY = [/^\/$/, /^\/me(\/|$)/, /^\/applications/, /^\/invites?(\/|$)/, /^\/jobs\/saved/, /^\/companies\/new/, /^\/messages/, /^\/recommendations/, /^\/referrals/, /^\/companies\/[^/]+\/(manage|blogs)/];

export function Nav() {
  const { me, refresh } = useSession();
  const path = usePathname();
  const router = useRouter();
  const staff = isStaff(me);
  const unreadChats = useUnreadChats(!!me && !staff, me?.unreadMessages ?? 0);
  useEffect(() => { if (staff && MEMBER_ONLY.some((r) => r.test(path))) router.replace("/admin"); }, [staff, path, router]);
  // "/" is the feed: active only on the home page. Jobs stays active on My applications, which lives under Jobs.
  const active = (href: string) => href === "/" ? path === "/" : path.startsWith(href) || (href === "/jobs" && (path.startsWith("/applications") || path.startsWith("/invites") || path.startsWith("/referrals")));
  const link = (href: string, text: React.ReactNode, label?: string) => (
    <Link href={href} aria-label={label} title={label} className={cx("rounded-md px-2.5 py-1.5 text-sm transition-colors hover:bg-header-soft hover:text-header-ink", active(href) ? "bg-header-soft font-medium text-header-ink" : "text-header-muted")}>{text}</Link>
  );
  return (
    <header className="bg-header shadow-sm">
      <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-4 py-2" aria-label="Main">
        <Link href={staff ? "/admin" : "/"} className="mr-3 flex items-center gap-2 text-lg font-semibold text-header-ink"><LogoMark size={28} color="#ffffff" accent="#f59e0b" />Cohort</Link>
        {staff && link("/admin", "Admin console")}
        {me && !staff && link("/", "Feed")}
        {link("/jobs", "Jobs")}
        {link("/courses", "Courses")}
        {link("/search", "Search")}
        <div className="ml-auto flex items-center gap-1">
          {me ? (
            <>
              {!staff && me.memberships.map((m) => <span key={m.companyId}>{link(m.role === "content_editor" ? `/companies/${m.companyId}/blogs` : `/companies/${m.companyId}/manage`, m.name)}</span>)}
              {!staff && link("/messages", <ChatIcon count={unreadChats} />, unreadChats ? `Messages, ${unreadChats} unread` : "Messages")}
              {link("/notifications", <BellIcon count={me.unreadNotifications} />, me.unreadNotifications ? `Notifications, ${me.unreadNotifications} unread` : "Notifications")}
              {staff
                ? <span className="px-2.5 py-1.5 text-sm text-header-muted">{me.account.platformRole === "admin" ? "Platform Admin" : "Moderator"}</span>
                : link("/me", <span className="flex items-center gap-1.5"><Avatar src={me.profile?.avatarUrl} name={me.profile?.name ?? "Me"} size={22} />{me.profile?.name?.split(" ")[0] ?? "Me"}</span>)}
              {link("/settings", "Settings")}
              <button className="rounded-md px-2.5 py-1.5 text-sm text-header-muted hover:bg-header-soft hover:text-header-ink" onClick={async () => { await api("/auth/logout", { method: "POST" }); await refresh(); router.push("/"); }}>
                Log out
              </button>
            </>
          ) : (
            <>
              {link("/login", "Log in")}
              <Link href="/signup" className="ml-1 rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-header hover:bg-brand-50">Join</Link>
            </>
          )}
        </div>
      </nav>
      {me && !staff && !me.account.emailVerified && <VerifyBanner email={me.account.email} />}
    </header>
  );
}
