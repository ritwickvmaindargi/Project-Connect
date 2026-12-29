import Link from "next/link";
import { jobPagePath } from "@/lib/links";
import { JobCard } from "./JobCard";
import { Alert, ButtonLink, Card } from "./ui";

const n = (count: number, one: string, many = one + "s") => `${count} ${count === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

export const jobPageTitle = (d: any) => (d.role ? `${d.role.name} jobs` : "Jobs") + (d.city ? (d.city.name.startsWith("Remote") ? `, ${d.city.name}` : ` in ${d.city.name}`) : " in India");

/** The facts in the intro come from the open jobs themselves, so every page says something true and different (GS3). */
export function jobPageIntro(d: any) {
  const f = d.facts;
  return [
    `${n(d.total, "open job")} right now${f.thisWeek ? `, ${f.thisWeek} added in the last 7 days` : ""}.`,
    f.employers.length ? `Hiring most: ${list(f.employers.slice(0, 3).map((e: any) => `${e.name} (${e.jobs})`))}.` : "",
    f.skills.length ? `Skills asked for most: ${list(f.skills.slice(0, 5).map((s: any) => s.name))}.` : "",
    f.remote + f.hybrid ? `${[f.remote && n(f.remote, "remote job"), f.hybrid && n(f.hybrid, "hybrid job")].filter(Boolean).join(" and ")}.` : "",
  ].filter(Boolean).join(" ");
}

export function JobPageView({ d }: { d: any | null }) {
  if (!d) return <Alert tone="warn">This page is taking longer than usual. Please reload it in a minute, or see <Link href="/jobs" className="underline">all jobs</Link>.</Alert>;
  const base = jobPagePath(d.role?.slug, d.city?.slug);
  const href = (page: number) => (page > 1 ? `${base}?page=${page}` : base);
  const related = (title: string, items: any[], text: (p: any) => string) => items.length > 0 && (
    <Card title={title}><ul className="flex flex-wrap gap-2 text-sm">{items.map((p) => (
      <li key={`${p.role.slug}/${p.city.slug}`}><Link href={jobPagePath(p.role.slug, p.city.slug)} className="inline-block rounded-full border border-line bg-white px-3 py-1 text-brand-700 hover:bg-brand-50">{text(p)} ({p.jobs})</Link></li>
    ))}</ul></Card>
  );
  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link href="/jobs" className="hover:underline">Jobs</Link> › <Link href="/jobs/explore" className="hover:underline">By role and city</Link>
        {d.role && d.city && <> › <Link href={jobPagePath(d.role.slug)} className="hover:underline">{d.role.name}</Link></>}
      </nav>
      <div>
        <h1 className="text-2xl font-semibold text-brand-800">{jobPageTitle(d)}</h1>
        <p className="mt-2 max-w-3xl text-muted">{jobPageIntro(d)}</p>
      </div>
      <div className="space-y-3">{d.items.map((j: any) => <JobCard key={j.id} j={j} />)}</div>
      <div className="flex gap-2">
        {d.page > 1 && <ButtonLink variant="secondary" href={href(d.page - 1)}>Previous</ButtonLink>}
        {d.page * d.pageSize < d.total && <ButtonLink variant="secondary" href={href(d.page + 1)}>Next</ButtonLink>}
      </div>
      {d.role && related(`${d.role.name} jobs in ${d.city ? "other places" : "each place"}`, d.sameRoleElsewhere, (p) => p.city.name)}
      {d.city && related(d.city.name.startsWith("Remote") ? "Remote jobs by role" : `${d.role ? "Other jobs" : "Jobs"} in ${d.city.name}`, d.sameCityOtherRoles, (p) => p.role.name)}
    </div>
  );
}
