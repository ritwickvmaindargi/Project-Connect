"use client";
import Link from "next/link";
import { LABELS } from "@connect/shared";
import { fmtDate, fmtMoney } from "@/lib/api";
import { industryLabel } from "@/lib/taxonomy";
import { Badge } from "./ui";

export const priceText = (c: { priceInr: number }) => (c.priceInr === 0 ? "Free" : fmtMoney(c.priceInr));

export function EnrolmentBadge({ c }: { c: any }) {
  if (c.badge?.status === "active") return <Badge tone="good">✓ Passed · {c.badge.band}</Badge>;
  if (c.badge?.status === "expired") return <Badge tone="warn">Badge expired</Badge>;
  const e = c.enrolment;
  if (!e) return null;
  if (e.status === "in_progress") return <Badge tone="info">In progress · {e.chaptersDone}/{c.chapterCount}</Badge>;
  if (e.status === "exam_open") return <Badge tone="warn">Exam open until {fmtDate(e.examClosesAt)}</Badge>;
  if (e.status === "closed") return <Badge>Access ended</Badge>;
  return null;
}

/** A course in the Courses tab list. */
export function CourseCard({ c }: { c: any }) {
  return (
    <Link href={`/courses/${c.id}`} className="flex flex-col overflow-hidden rounded-lg border border-line bg-white shadow-sm transition hover:border-brand-300 hover:shadow">
      {c.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.coverUrl} alt="" className="h-32 w-full object-cover" />
      ) : (
        <div className="grid h-32 place-items-center bg-gradient-to-br from-brand-700 to-brand-900 px-4 text-center text-lg font-semibold text-white">{c.title}</div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="font-semibold text-ink">{c.title}</div>
        <p className="line-clamp-2 text-sm text-muted">{c.summary}</p>
        <div className="mt-auto flex flex-wrap items-center gap-1.5 text-xs">
          <Badge tone={c.free ? "good" : "info"}>{priceText(c)}</Badge>
          <Badge>{LABELS.courseLevel[c.level as keyof typeof LABELS.courseLevel]}</Badge>
          <Badge>{c.chapterCount} chapters</Badge>
          {c.certification && <Badge tone="warn">Earns {c.certification.name}</Badge>}
          <span className="text-muted">{industryLabel(c.industry)}</span>
        </div>
        <EnrolmentBadge c={c} />
      </div>
    </Link>
  );
}
