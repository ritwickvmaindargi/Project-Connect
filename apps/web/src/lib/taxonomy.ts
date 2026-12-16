"use client";
import { useEffect, useState } from "react";
import { api } from "./api";

export interface Item { id: number; name: string; industry?: string | null; state?: string | null; country?: string; active?: boolean }
export interface Taxonomy { roles: Item[]; skills: Item[]; topics: Item[]; locations: Item[] }

let cache: Promise<Taxonomy> | null = null;
export function useTaxonomy() {
  const [t, setT] = useState<Taxonomy | null>(null);
  useEffect(() => {
    cache ??= api<Taxonomy>("/taxonomy");
    cache.then(setT).catch(() => (cache = null));
  }, []);
  return t;
}
