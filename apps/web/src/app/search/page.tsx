"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { useTaxonomy } from "@/lib/taxonomy";
import { Badge, Card, Empty, PageHeader, Select, Tabs, TextInput, VerifiedBadge } from "@/components/ui";

export default function Search() {
  const tax = useTaxonomy();
  const [type, setType] = useState<"people" | "companies">("people");
  const [f, setF] = useState({ q: "", roleId: "", skillId: "" });
  const [res, setRes] = useState<any>(null);
  useEffect(() => {
    const t = setTimeout(() => api(`/search?${qs({ type, ...(type === "people" ? f : { q: f.q }) })}`).then(setRes), 250);
    return () => clearTimeout(t);
  }, [type, f]);
  return (
    <div>
      <PageHeader title="People and companies" />
      <Tabs tabs={[{ id: "people", label: "People" }, { id: "companies", label: "Companies" }]} value={type} onChange={(t) => setType(t as any)} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextInput label="Search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder={type === "people" ? "Name, headline, role or skill" : "Company name or domain"} />
        {type === "people" && tax && <>
          <Select label="Role" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })} placeholder="Any" options={tax.roles.map((r) => ({ value: r.id, label: r.name }))} />
          <Select label="Skill" value={f.skillId} onChange={(e) => setF({ ...f, skillId: e.target.value })} placeholder="Any" options={tax.skills.map((r) => ({ value: r.id, label: r.name }))} />
        </>}
      </div>
      <Card>
        <ul className="divide-y divide-line">
          {(res?.items ?? []).map((x: any) => (
            <li key={x.id} className="py-3">
              {type === "people" ? (
                <>
                  <Link href={`/people/${x.id}`} className="font-medium underline">{x.name}</Link> {x.isFresher && <Badge tone="info">Fresher</Badge>}
                  <div className="text-sm text-muted">{[x.headline, x.role, x.currentCompany, x.location].filter(Boolean).join(" · ")}</div>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <Link href={`/companies/${x.id}`} className="font-medium underline">{x.name}</Link> <VerifiedBadge verified={x.verified} />
                  <span className="text-sm text-muted">{x.type === "agency" ? "Staffing agency" : "Company"} · {x.industry === "it" ? "IT" : "Marketing"} · {x.sizeBand}</span>
                </div>
              )}
            </li>
          ))}
          {res && !res.items.length && <Empty>No results.</Empty>}
        </ul>
      </Card>
    </div>
  );
}
