"use client";
import Link from "next/link";
import { companyPath, personPath } from "@/lib/links";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { TopicPicker } from "@/components/topic-picker";
import { industryLabel, roleOptions, useTaxonomy } from "@/lib/taxonomy";
import { PostCard } from "@/components/posts";
import { Badge, Card, Empty, PageHeader, Select, Tabs, TextInput, VerifiedBadge } from "@/components/ui";

export default function Search() {
  const tax = useTaxonomy();
  const [type, setType] = useState<"people" | "companies" | "posts">("people");
  const [f, setF] = useState({ q: "", roleId: "", skillId: "", topicId: "" });
  const [raw, setRes] = useState<any>(null);
  const res = raw?.type === type ? raw : null;
  useEffect(() => {
    setRes(null);
    const url = type === "posts" ? `/posts/search?${qs({ q: f.q, topicId: f.topicId })}` : `/search?${qs({ type, ...(type === "people" ? { q: f.q, roleId: f.roleId, skillId: f.skillId } : { q: f.q }) })}`;
    const t = setTimeout(() => api<any>(url).then((r) => setRes({ ...r, type })), 250);
    return () => clearTimeout(t);
  }, [type, f]);
  // Nothing typed or picked: the API suggests colleagues and people you follow instead of listing everyone.
  const suggested = type === "people" && !!res?.suggested;
  return (
    <div>
      <PageHeader title="Search" />
      <Tabs tabs={[{ id: "people", label: "People" }, { id: "companies", label: "Companies" }, { id: "posts", label: "Posts" }]} value={type} onChange={(t) => setType(t as any)} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextInput label="Search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder={type === "people" ? "Name, headline, role or skill" : type === "posts" ? "Keywords in diaries and blogs" : "Company name or domain"} />
        {type === "posts" && tax && <div className="space-y-1">
          <span className="block text-sm font-medium">Topic</span>
          <TopicPicker topics={tax.topics} topicId={f.topicId} onChange={(topicId) => setF({ ...f, topicId })} placeholder="Any" className="w-full" />
        </div>}
        {type === "people" && tax && <>
          <Select label="Role" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })} placeholder="Any" options={roleOptions(tax.roles).map((r) => ({ value: r.id, label: r.name }))} />
          <Select label="Skill" value={f.skillId} onChange={(e) => setF({ ...f, skillId: e.target.value })} placeholder="Any" options={tax.skills.map((r) => ({ value: r.id, label: r.name }))} />
        </>}
      </div>
      {type === "posts" ? (
        <div className="space-y-3">
          {(res?.items ?? []).map((p: any) => <PostCard key={p.id} post={p} />)}
          {res && !res.items.length && <Card><Empty>No posts found.</Empty></Card>}
        </div>
      ) : <Card title={suggested && res.items.length ? "People you may be looking for" : undefined}>
        <ul className="divide-y divide-line">
          {(res?.items ?? []).map((x: any) => (
            <li key={x.id} className="py-3">
              {type === "people" ? (
                <>
                  <Link href={personPath(x)} className="font-medium underline">{x.name}</Link> {x.isFresher && <Badge tone="info">Fresher</Badge>}{x.isStudent && <Badge tone="info">Student</Badge>}
                  <div className="text-sm text-muted">{[x.headline, x.role, x.currentCompany, x.location].filter(Boolean).join(" · ")}</div>
                  {suggested && <div className="text-xs text-muted">{[x.colleague && "Works where you work", x.following && "You follow them"].filter(Boolean).join(" · ")}</div>}
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <Link href={companyPath(x)} className="font-medium underline">{x.name}</Link> <VerifiedBadge verified={x.verified} />
                  <span className="text-sm text-muted">{x.type === "agency" ? "Staffing agency" : "Company"} · {industryLabel(x.industry)} · {x.sizeBand}</span>
                </div>
              )}
            </li>
          ))}
          {res && !res.items.length && <Empty>{suggested ? "Search by name, headline, role or skill to find people." : "No results."}</Empty>}
        </ul>
      </Card>}
    </div>
  );
}
