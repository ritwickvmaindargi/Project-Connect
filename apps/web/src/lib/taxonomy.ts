"use client";
import { useEffect, useState } from "react";
import { api } from "./api";

export interface Item { id: number; name: string; industry?: string | null; state?: string | null; country?: string; issuer?: string; active?: boolean }
export interface Taxonomy { roles: Item[]; skills: Item[]; topics: Item[]; locations: Item[]; certifications: Item[] }

let cache: Promise<Taxonomy> | null = null;
export function useTaxonomy() {
  const [t, setT] = useState<Taxonomy | null>(null);
  useEffect(() => {
    cache ??= api<Taxonomy>("/taxonomy");
    cache.then(setT).catch(() => (cache = null));
  }, []);
  return t;
}

/** Posting topics are industry topics only (17 Dec). Groups them by industry, the reader's own industry first. */
export const INDUSTRY_LABEL: Record<string, string> = { it: "IT", marketing: "Marketing" };
export function topicGroups(topics: Item[], first?: string | null, industry?: string | null) {
  const order = first === "marketing" ? ["marketing", "it"] : ["it", "marketing"];
  return order
    .filter((ind) => !industry || ind === industry)
    .map((ind) => ({ industry: ind, label: INDUSTRY_LABEL[ind], topics: topics.filter((t) => t.industry === ind) }))
    .filter((g) => g.topics.length);
}
export const topicLabel = (t: Item) => (t.industry ? `${t.name} (${INDUSTRY_LABEL[t.industry] ?? t.industry})` : t.name);
