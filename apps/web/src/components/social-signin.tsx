"use client";
/**
 * Continue with Google or LinkedIn (Ritwick, 21-22 Dec). Both share name, email and profile photo; each button
 * shows only once its keys are set on the API.
 */
import { useEffect, useState } from "react";
import { api, safeNext } from "@/lib/api";

export type SocialProvider = "google" | "linkedin";
export const PROVIDER_NAME: Record<SocialProvider, string> = { google: "Google", linkedin: "LinkedIn" };

export function useSocialProviders() {
  const [on, setOn] = useState<{ google: boolean; linkedin: boolean }>({ google: false, linkedin: false });
  useEffect(() => { api<{ google: boolean; linkedin: boolean }>("/auth/providers").then(setOn).catch(() => {}); }, []);
  return on;
}

function Mark({ provider }: { provider: SocialProvider }) {
  if (provider === "linkedin") {
    return (
      <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" className="shrink-0"><rect width="24" height="24" rx="4" fill="#0A66C2" /><path fill="#fff" d="M7.1 9.5h2.6V18H7.1zM8.4 5.4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3M11.3 9.5h2.5v1.2c.4-.7 1.3-1.4 2.6-1.4 2.7 0 3.2 1.8 3.2 4.1V18H17v-4c0-1 0-2.2-1.4-2.2s-1.6 1-1.6 2.1V18h-2.6z" /></svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 48 48" width="18" height="18" className="shrink-0">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Keeps ?next= (e.g. back to a job) through the round trip. */
export function SocialButton({ provider }: { provider: SocialProvider }) {
  const base = `/api/auth/${provider}/start`;
  const [href, setHref] = useState(base);
  useEffect(() => { const n = safeNext(); if (n) setHref(`${base}?next=${encodeURIComponent(n)}`); }, [base]);
  return (
    <a href={href} className="flex w-full items-center justify-center gap-2 rounded-md border border-line bg-white px-4 py-2 text-sm font-medium hover:bg-canvas">
      <Mark provider={provider} /> Continue with {PROVIDER_NAME[provider]}
    </a>
  );
}

/** The buttons, or nothing when neither is switched on. */
export function SocialButtons({ or }: { or: string }) {
  const on = useSocialProviders();
  if (!on.google && !on.linkedin) return null;
  return (
    <div className="mb-4 space-y-2">
      {on.google && <SocialButton provider="google" />}
      {on.linkedin && <SocialButton provider="linkedin" />}
      <p className="pt-1 text-center text-xs text-muted">{or}</p>
    </div>
  );
}

export const SOCIAL_ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  failed: "That sign-in did not work. Please try again.",
  suspended: "This account is not active.",
  no_email: "We did not get an email address, so we could not sign you in.",
  email_unverified: "An account with this email exists, but the email is not verified there. Log in with your password instead.",
  off: "That sign-in option is not switched on yet.",
};
