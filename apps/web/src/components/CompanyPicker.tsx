"use client";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { api, qs } from "@/lib/api";
import { VerifiedBadge } from "./ui";

/** Finds an existing company profile by name or domain. */
export function CompanyPicker({ value, onChange }: { value: { id: string; name: string } | null; onChange: (c: { id: string; name: string } | null) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<any[]>([]);
  const id = useId();
  useEffect(() => {
    if (q.length < 2) return setItems([]);
    const t = setTimeout(() => api(`/search?${qs({ type: "companies", q })}`).then((r) => setItems(r.items)), 200);
    return () => clearTimeout(t);
  }, [q]);
  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md border border-line px-3 py-2 text-sm">
        <span>{value.name}</span>
        <button type="button" className="text-brand-700 underline" onClick={() => onChange(null)}>Change</button>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">Company</label>
      <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by company name or domain" className="w-full rounded-md border border-line px-3 py-2 text-sm" />
      {q.length >= 2 && (
        <ul className="rounded-md border border-line bg-white text-sm">
          {items.map((c) => (
            <li key={c.id}>
              <button type="button" className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-canvas" onClick={() => onChange({ id: c.id, name: c.name })}>
                {c.name} <VerifiedBadge verified={c.verified} />
              </button>
            </li>
          ))}
          <li className="px-3 py-1.5 text-muted">Not listed? <Link href="/companies/new" className="text-brand-700 underline">Create the company profile</Link> (you will need a work email on its domain).</li>
        </ul>
      )}
    </div>
  );
}
