"use client";
import { useState } from "react";
import { personPath } from "@/lib/links";
import { SITE_URL } from "@/lib/site";
import { Button, Card } from "./ui";

export function CopyButton({ text, children }: { text: string; children: React.ReactNode }) {
  const [done, setDone] = useState(false);
  return <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }, () => {})}>{done ? "Copied" : children}</Button>;
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** On your own profile: a link for a CV or email signature, and a snippet for a personal website (GS10). */
export function ShareProfile({ p }: { p: { id: string; name: string } }) {
  const url = SITE_URL + personPath(p);
  return (
    <Card title="Share your profile">
      <p className="mb-3 text-sm text-muted">Add your profile to your CV, email signature or website, so people can see your confirmed work history.</p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={url}>Copy link</CopyButton>
        <CopyButton text={`<a href="${attr(url)}">${attr(p.name)} on Cohort</a>`}>Copy code for a website</CopyButton>
      </div>
    </Card>
  );
}
