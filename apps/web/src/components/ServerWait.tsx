"use client";
import { useEffect, useState } from "react";
import { onServerWait } from "@/lib/request";

/** Shown while we wait for a sleeping server or a lost connection, so a slow first visit does not look broken. */
export function ServerWait() {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => onServerWait(setWaiting), []);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      {waiting && (
        <div className="flex items-center gap-3 rounded-lg border border-line bg-white px-4 py-3 text-sm shadow-lg">
          <span aria-hidden className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
          <span>Connecting to Cohort… This can take a minute or two. Please keep this page open.</span>
        </div>
      )}
    </div>
  );
}
