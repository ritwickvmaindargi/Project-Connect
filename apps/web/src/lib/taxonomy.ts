"use client";
import { useEffect, useState } from "react";
import { INDUSTRIES, LABELS } from "@connect/shared";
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

/** Industry names and choices, A to Z (30 Dec: 27 of them). */
export const INDUSTRY_LABEL: Record<string, string> = LABELS.industry;
export const industryLabel = (i?: string | null) => (i ? INDUSTRY_LABEL[i] ?? i : null);
export const industryOptions = INDUSTRIES.map((i) => ({ value: i, label: INDUSTRY_LABEL[i] })).sort((a, b) => a.label.localeCompare(b.label));

/** Every skill, with the member's own industry and the shared skills first: many skills fit several fields (30 Dec). */
export function skillChoices(skills: Item[], industry?: string | null) {
  const other = (s: Item) => (industry && s.industry && s.industry !== industry ? 1 : 0);
  return [...skills].sort((a, b) => other(a) - other(b) || a.name.localeCompare(b.name));
}

/** One topic list with no industry step (28 Dec): the member's own industry first, the rest A to Z, narrowed by typed text. */
export function topicChoices(topics: Item[], industry?: string | null, query = "") {
  const q = query.trim().toLowerCase();
  const starts = (t: Item) => (q && t.name.toLowerCase().startsWith(q) ? 0 : 1);
  const found = topics.filter((t) => t.name.toLowerCase().includes(q)).sort((a, b) => starts(a) - starts(b) || a.name.localeCompare(b.name));
  const isOwn = (t: Item) => !!industry && t.industry === industry;
  return { own: found.filter(isOwn), others: found.filter((t) => !isOwn(t)) };
}

/**
 * Role pickers that list every industry: a name used in more than one industry (Project Manager) shows its industry,
 * "Project Manager (IT)", so the choices can be told apart (21 Dec). Sorted by name.
 */
export function roleOptions(roles: Item[]) {
  const count = new Map<string, number>();
  for (const r of roles) count.set(r.name, (count.get(r.name) ?? 0) + 1);
  return [...roles]
    .sort((a, b) => a.name.localeCompare(b.name) || (industryLabel(a.industry) ?? "").localeCompare(industryLabel(b.industry) ?? ""))
    .map((r) => ({ ...r, name: (count.get(r.name) ?? 0) > 1 && r.industry ? `${r.name} (${industryLabel(r.industry)})` : r.name }));
}

/** Locations now go beyond India (17 Dec), so lists show the country: "Dubai, United Arab Emirates". */
const countryNames = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
export function locationLabel(l: Item) {
  if (!l.country || l.country === "ZZ" || l.name.startsWith("Remote")) return l.name;
  const country = countryNames?.of(l.country) ?? l.country;
  return country === l.name ? l.name : `${l.name}, ${country}`;
}
/** Locations sorted by country (India first), then name, with labels that name the country. */
export function locationOptions(locations: Item[]) {
  const rank = (l: Item) => (l.country === "IN" ? "0" : l.country === "ZZ" ? "2" : "1" + (countryNames?.of(l.country ?? "") ?? ""));
  return [...locations].sort((a, b) => rank(a).localeCompare(rank(b)) || a.name.localeCompare(b.name)).map((l) => ({ ...l, name: locationLabel(l) }));
}
