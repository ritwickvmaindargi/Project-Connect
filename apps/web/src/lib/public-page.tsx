import "server-only";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SITE_NAME, SITE_URL } from "./site";

const API = process.env.API_URL ?? "http://localhost:4000";
const SEARCH_BOTS = /googlebot|google-inspectiontool|bingbot|duckduckbot|yandex|baiduspider|applebot|gptbot|oai-searchbot|perplexitybot|claudebot/i;

type Result<T> = { state: "ok"; data: T } | { state: "missing" } | { state: "down" };

/**
 * Reads the API as a visitor. Answers are kept for five minutes and served while a newer copy is fetched, so a page that was
 * read once still arrives in full when the API is asleep. `cache` makes the title and the page share one read.
 */
export const readPublic = cache(async (path: string, revalidate = 300, timeoutMs = 9000): Promise<Result<any>> => {
  try {
    const r = await fetch(API + path, { next: { revalidate }, signal: AbortSignal.timeout(timeoutMs) });
    if (r.status === 404 || r.status === 400) return { state: "missing" };
    if (!r.ok) return { state: "down" };
    return { state: "ok", data: await r.json() };
  } catch {
    return { state: "down" };
  }
});

export const isSignedIn = cache(async () => (await cookies()).has("sid"));

/**
 * Public data for a page. Missing gives a real 404. If the API is down, people get the usual loading page, and search engines get
 * an error so that they come back later instead of listing an empty page. Members' pages load in the browser, except with `everyone`.
 */
export async function loadPublic<T = any>(path: string, opts: { everyone?: boolean } = {}): Promise<T | null> {
  if (!opts.everyone && (await isSignedIn())) return null;
  const r = await readPublic(path);
  if (r.state === "missing") notFound();
  if (r.state === "ok") return r.data as T;
  if (SEARCH_BOTS.test((await headers()).get("user-agent") ?? "")) throw new Error("The API is not answering; asking the search engine to come back later");
  return null;
}

export const clip = (s: string, n = 155) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…";
};

/** Title, description, main address and share card for a public page. */
export function pageMeta(o: { title: string; description?: string; path: string; image?: string | null; index?: boolean; type?: "website" | "article" | "profile" }): Metadata {
  const description = clip(o.description || "The verified professional network.");
  const images = [o.image ? { url: o.image } : { url: "/share.png", width: 1200, height: 630, alt: `${SITE_NAME}, the verified professional network` }];
  return {
    title: o.title, description,
    alternates: { canonical: o.path },
    openGraph: { title: o.title, description, url: o.path, siteName: SITE_NAME, type: o.type ?? "website", locale: "en_IN", images },
    twitter: { card: "summary_large_image", title: o.title, description, images: images.map((i) => i.url) },
    ...(o.index === false ? { robots: { index: false, follow: true } } : {}),
  };
}

export const abs = (path: string) => new URL(path, SITE_URL).toString();

/** Google's labels (structured data). `<` is escaped so text typed by people can never close the script tag. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c") }} />;
}
export const breadcrumbs = (items: [string, string][]) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: abs(path) })),
});
