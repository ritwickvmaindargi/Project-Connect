"use client";
import Link from "next/link";
import { fmtDate, salaryText } from "@/lib/api";
import { companyPath, jobPath } from "@/lib/links";
import { useSession } from "@/lib/session";
import { ReplyBadge } from "./reply-score";
import { SaveJobButton } from "./SaveJobButton";
import { SkillFitBadge } from "./SkillFit";
import { label } from "./status";
import { Badge, Card, ListedByBadge, VerifiedBadge } from "./ui";

/** A job in a list: the Jobs page and the role and city pages. */
export function JobCard({ j }: { j: any }) {
  const { me } = useSession();
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link href={jobPath(j)} className="text-lg font-semibold text-brand-700 hover:underline">{j.title}</Link>
          {j.listedByPlatform ? (
            <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">{j.employerName}</span> <Link href={companyPath(j.company)}><ListedByBadge name={j.company.name} /></Link></div>
          ) : <div className="flex items-center gap-2 text-sm"><Link href={companyPath(j.company)} className="underline">{j.company.name}</Link> <VerifiedBadge verified={j.company.verified} />{j.hiringType === "on_behalf_of_client" && <Badge>{j.clientName ? `Agency, for ${j.clientName}` : "Agency, for a client"}</Badge>}</div>}
        </div>
        <div className="flex items-center gap-2">
          <div className="rounded-md bg-accent-50 px-2 py-1 text-right text-sm font-semibold text-accent-700">{j.salary.min == null && j.listedByPlatform ? "Salary not disclosed" : salaryText(j.salary)}</div>
          {me && <SaveJobButton size="sm" jobId={j.id} saved={j.viewerSaved} />}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <Badge>{j.locations.map((l: any) => l.name).join(", ")}</Badge><Badge>{label("workMode", j.workMode)}</Badge><Badge>{j.experience.min}–{j.experience.max} yrs</Badge>
        {j.visaSponsorship != null && <Badge tone={j.visaSponsorship ? "good" : "neutral"}>Visa sponsorship: {j.visaSponsorship ? "Yes" : "No"}</Badge>}
        {j.hiringForeigners != null && <Badge tone={j.hiringForeigners ? "good" : "neutral"}>Foreign nationals: {j.hiringForeigners ? "Yes" : "No"}</Badge>}
        <SkillFitBadge fit={j.viewerFit} />
        {j.requiredCertifications.length > 0 && <Badge tone="warn">Must have: {j.requiredCertifications.map((c: any) => c.name).join(", ")}</Badge>}
        <ReplyBadge score={j.companyReplyScore} />
        <span className="text-muted">Posted {fmtDate(j.publishedAt)}</span>
      </div>
    </Card>
  );
}
