"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { industryOptions } from "@/lib/taxonomy";
import { priceText } from "@/components/courses";
import { Badge, Button, Card, Empty, ErrorText, Select, TextInput } from "@/components/ui";

/** Admin console tab: every course, plus a quick "new course" form that opens the editor. */
export function AdminCourses() {
  const { data } = useApi<any[]>("/admin/courses");
  const router = useRouter();
  const [f, setF] = useState({ title: "", industry: "it" });
  const { busy, error, run } = useAction();
  return (
    <Card title="Courses" actions={<Link href="/courses" className="text-sm underline">Open the Courses tab</Link>}>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <TextInput label="New course title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <Select label="Industry" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} options={industryOptions} />
        <Button busy={busy} onClick={() => run(async () => { const r = await api<any>("/admin/courses", { body: f }); router.push(`/admin/courses/${r.id}`); })}>Create course</Button>
      </div>
      <ErrorText error={error} />
      <ul className="divide-y divide-line text-sm">
        {(data ?? []).map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="flex flex-wrap items-center gap-2">
              <Link href={`/admin/courses/${c.id}`} className="font-medium underline">{c.title}</Link>
              <Badge tone={c.status === "published" ? "good" : c.status === "draft" ? "warn" : "neutral"}>{c.status}</Badge>
              <Badge>{priceText(c)}</Badge>
            </span>
            <span className="text-muted">{c.chapterCount} chapters · {c.learners} learners · {c.passed} passed</span>
          </li>
        ))}
        {data && !data.length && <Empty>No courses yet. Create the first one above.</Empty>}
      </ul>
    </Card>
  );
}
