"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { isStaff, useSession } from "@/lib/session";
import { useEffect, useState } from "react";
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

/** Member-only pages: an admin account is sent to the console instead (it has no profile, feed or applications). */
const MEMBER_ONLY = [/^\/$/, /^\/me(\/|$)/, /^\/applications/, /^\/jobs\/saved/, /^\/companies\/new/, /^\/companies\/[^/]+\/(manage|blogs)/];

export function Nav() {
  const { me, refresh } = useSession();
  const path = usePathname();
  const router = useRouter();
  const staff = isStaff(me);
  useEffect(() => { if (staff && MEMBER_ONLY.some((r) => r.test(path))) router.replace("/admin"); }, [staff, path, router]);
  const link = (href: string, text: React.ReactNode) => (
    <Link href={href} className={cx("rounded-md px-2.5 py-1.5 text-sm transition-colors hover:bg-header-soft hover:text-header-ink", path.startsWith(href) ? "bg-header-soft font-medium text-header-ink" : "text-header-muted")}>{text}</Link>
  );
  return (
    <header className="bg-header shadow-sm">
      <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-4 py-2" aria-label="Main">
        <Link href={staff ? "/admin" : "/"} className="mr-3 flex items-center gap-2 text-lg font-semibold text-header-ink"><span aria-hidden className="grid h-7 w-7 place-items-center rounded-md bg-accent-600 text-sm font-bold text-header">C</span>Connect</Link>
        {staff && link("/admin", "Admin console")}
        {link("/jobs", "Jobs")}
        {link("/courses", "Courses")}
        {link("/search", "Search")}
        {me && !staff && link("/applications", "My applications")}
        <div className="ml-auto flex items-center gap-1">
          {me ? (
            <>
              {!staff && me.memberships.map((m) => <span key={m.companyId}>{link(m.role === "content_editor" ? `/companies/${m.companyId}/blogs` : `/companies/${m.companyId}/manage`, m.name)}</span>)}
              {link("/notifications", <>Notifications{me.unreadNotifications > 0 && <span className="ml-1 rounded-full bg-accent-100 px-1.5 text-xs font-semibold text-accent-700">{me.unreadNotifications}</span>}</>)}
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
