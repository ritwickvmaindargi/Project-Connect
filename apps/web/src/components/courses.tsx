"use client";
import Link from "next/link";
import { coursePath } from "@/lib/links";
import { LABELS } from "@connect/shared";
import { fmtDate, fmtMoney } from "@/lib/api";
import { industryLabel } from "@/lib/taxonomy";
import { useApi } from "@/lib/hooks";
import { Badge, Card } from "./ui";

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
    <Link href={coursePath(c)} className="flex flex-col overflow-hidden rounded-lg border border-line bg-white shadow-sm transition hover:border-brand-300 hover:shadow">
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

/** Sidebar card: courses suggested for the member's role (or industry), below the follow suggestions.
 *  Courses already passed are left out; nothing shows when there is nothing to suggest. */
export function CourseSuggestions({ limit = 3 }: { limit?: number }) {
  const { data } = useApi<any>("/courses?view=suggested");
  const items = (data?.items ?? []).filter((c: any) => c.badge?.status !== "active").slice(0, limit);
  if (!items.length) return null;
  return (
    <Card title="Courses for you" actions={<Link href="/courses" className="text-sm text-brand-700 underline">All</Link>}>
      <ul className="divide-y divide-line">
        {items.map((c: any) => (
          <li key={c.id} className="py-2">
            <Link href={coursePath(c)} className="block text-sm font-medium hover:underline">{c.title}</Link>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
              <Badge tone={c.free ? "good" : "info"}>{priceText(c)}</Badge>
              {c.certification && <Badge tone="warn">Earns {c.certification.name}</Badge>}
              {c.enrolment?.status === "in_progress" && <Badge tone="info">In progress · {c.enrolment.chaptersDone}/{c.chapterCount}</Badge>}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">{data.fellBackToIndustry ? "Picked for your industry." : "Picked for your role."} Pass the exam to add a verified badge to your profile.</p>
    </Card>
  );
}
