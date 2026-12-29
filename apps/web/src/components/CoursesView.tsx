"use client";
import { useState } from "react";
import { COURSE_LEVELS, LABELS } from "@connect/shared";
import { qs } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { industryOptions } from "@/lib/taxonomy";
import { useGuest } from "@/components/Seed";
import { CourseCard } from "@/components/courses";
import { Alert, Empty, Loading, PageHeader, Select, Tabs, TextInput } from "@/components/ui";

/** COU-01: Suggested for you, All courses, My learning. */
export function CoursesView() {
  const { me, loading } = useSession();
  const guest = useGuest();
  const [tab, setTab] = useState<string | null>(null);
  const view = tab ?? (me ? "suggested" : "all");
  const [f, setF] = useState({ industry: "", level: "", price: "", q: "" });
  const { data, error } = useApi<any>(loading && !guest ? null : `/courses?${qs({ view, ...(view === "all" ? f : {}) })}`);
  return (
    <div>
      <PageHeader title="Courses" subtitle="Courses from Cohort. Pass the final exam to earn a verified badge and certificate on your profile." />
      <Tabs tabs={[...(me ? [{ id: "suggested", label: "Suggested for you" }] : []), { id: "all", label: "All courses" }, ...(me ? [{ id: "mine", label: "My learning" }] : [])]} value={view} onChange={setTab} />
      {view === "all" && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <TextInput label="Search" placeholder="Title or topic" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <Select label="Industry" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} options={[{ value: "", label: "Any" }, ...industryOptions]} />
          <Select label="Level" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} options={[{ value: "", label: "Any" }, ...COURSE_LEVELS.map((l) => ({ value: l, label: LABELS.courseLevel[l] }))]} />
          <Select label="Price" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} options={[{ value: "", label: "Any" }, { value: "free", label: "Free" }, { value: "paid", label: "Paid" }]} />
        </div>
      )}
      {error && <Alert tone="bad">{error.message}</Alert>}
      {!data ? <Loading /> : (
        <>
          {view === "suggested" && data.fellBackToIndustry && data.items.length > 0 && <p className="mb-3 text-sm text-muted">No courses for your role yet, so here are courses for your industry.</p>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.items.map((c: any) => <CourseCard key={c.id} c={c} />)}</div>
          {!data.items.length && <Empty>{view === "mine" ? "You have not started a course yet." : view === "suggested" ? "No courses for your role yet. Browse All courses." : "No courses match."}</Empty>}
        </>
      )}
    </div>
  );
}
