"use client";
import { useEffect } from "react";

/** Registers the small service worker that shows "You are offline" instead of the browser's error page (DECISIONS AP6). */
export function OfflineSupport() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
