"use client";
import { useEffect, useState } from "react";
import { ButtonLink, Card } from "./ui";

/** The full link to share. Built from the page's own address so it always points at the site the member is using. */
export function useInviteUrl(code: string | null | undefined) {
  const [url, setUrl] = useState("");
  useEffect(() => { if (code) setUrl(`${window.location.origin}/signup?invite=${code}`); }, [code]);
  return url;
}

export const inviteMessage = (url: string) =>
  `I'm on Connect, a professional network where work history is verified by companies and every job shows its salary. Join me: ${url}`;

/** Small prompt on the home sidebar. */
export function InviteCard() {
  return (
    <Card title="Invite a friend">
      <p className="text-sm text-muted">Bring colleagues and classmates to Connect. They follow you when they join, and you&apos;ll get a notification.</p>
      <div className="mt-3"><ButtonLink href="/invite">Get your invite link</ButtonLink></div>
    </Card>
  );
}
