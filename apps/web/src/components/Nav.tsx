"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useState } from "react";
import { cx } from "./ui";

function VerifyBanner({ email }: { email: string }) {
  const [sent, setSent] = useState(false);
  return (
    <div className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900" role="status">
      Check your inbox to verify {email}. You need a verified email to follow, apply, or create a company.{" "}
      {sent ? "A new link is on its way." : <button className="underline" onClick={() => api("/auth/resend-verification", { method: "POST" }).then(() => setSent(true))}>Resend</button>}
    </div>
  );
}

export function Nav() {
  const { me, refresh } = useSession();
  const path = usePathname();
  const router = useRouter();
  const link = (href: string, text: React.ReactNode) => (
    <Link href={href} className={cx("rounded-md px-2.5 py-1.5 text-sm hover:bg-canvas", path.startsWith(href) && "font-medium text-brand-700")}>{text}</Link>
  );
  return (
    <header className="border-b border-line bg-white">
      <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-4 py-2" aria-label="Main">
        <Link href="/" className="mr-3 text-lg font-semibold text-brand-700">Connect</Link>
        {link("/jobs", "Jobs")}
        {link("/search", "Search")}
        {me && link("/applications", "My applications")}
        <div className="ml-auto flex items-center gap-1">
          {me ? (
            <>
              {me.memberships.map((m) => <span key={m.companyId}>{link(m.role === "content_editor" ? `/companies/${m.companyId}/blogs` : `/companies/${m.companyId}/manage`, m.name)}</span>)}
              {me.account.platformRole !== "user" && link("/admin", "Admin")}
              {link("/notifications", <>Notifications{me.unreadNotifications > 0 && <span className="ml-1 rounded-full bg-brand-600 px-1.5 text-xs text-white">{me.unreadNotifications}</span>}</>)}
              {link("/me", me.profile?.name?.split(" ")[0] ?? "Me")}
              {link("/settings", "Settings")}
              <button className="rounded-md px-2.5 py-1.5 text-sm text-muted hover:bg-canvas" onClick={async () => { await api("/auth/logout", { method: "POST" }); await refresh(); router.push("/"); }}>
                Log out
              </button>
            </>
          ) : (
            <>
              {link("/login", "Log in")}
              <Link href="/signup" className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700">Join</Link>
            </>
          )}
        </div>
      </nav>
      {me && !me.account.emailVerified && <VerifyBanner email={me.account.email} />}
    </header>
  );
}
