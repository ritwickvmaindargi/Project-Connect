"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { Card, ErrorText, Loading } from "@/components/ui";

/** Settings: may Google list my profile and posts? (GS5) */
export function GoogleListingCard() {
  const { data, setData } = useApi<{ on: boolean }>("/me/google-listing");
  const { busy, error, run } = useAction();
  return (
    <div id="google">
      <Card title="Google and other search engines">
        {!data ? <Loading /> : <>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={data.on} disabled={busy}
              onChange={(e) => { const on = e.target.checked; run(async () => setData(await api("/me/google-listing", { method: "PUT", body: { on } }))); }} />
            <span><b>Show my profile on Google</b><br /><span className="text-muted">Your public profile and your own posts can appear in search results. Your email, phone, applications and messages never do. After you turn this off, Google can take a few days or weeks to remove what it already lists.</span></span>
          </label>
          <ErrorText error={error} />
        </>}
      </Card>
    </div>
  );
}

/** Shown once, on any page, to members who joined before profiles could be listed. They are not listed until they have seen it (GS6). */
export function GoogleListingNotice() {
  const { me } = useSession();
  const [closed, setClosed] = useState(false);
  const show = !!me?.googleListingNotice;
  useEffect(() => { if (show) api("/me/google-listing/notice-shown", { method: "POST" }).catch(() => {}); }, [show]);
  if (!show || closed) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-accent-50 px-4 py-2 text-center text-sm text-accent-700" role="status">
      <span>New: your public profile and posts can now appear on Google. You can <Link href="/settings#google" className="font-medium underline">turn this off in Settings</Link>. <Link href="/privacy#see" className="underline">Privacy policy</Link></span>
      <button className="font-medium underline" onClick={() => setClosed(true)}>OK</button>
    </div>
  );
}
