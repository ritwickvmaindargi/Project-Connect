import Link from "next/link";
import { Alert, Card } from "@/components/ui";
import { jobPagePath } from "@/lib/links";
import { loadPublic, pageMeta } from "@/lib/public-page";

export const metadata = pageMeta({ title: "Jobs by role and city · Cohort", description: "Find open jobs by role, by city, or both. Counts are updated through the day.", path: "/jobs/explore" });

export default async function Explore() {
  const d = await loadPublic("/seo/job-pages", { everyone: true });
  const links = (items: { key: string; href: string; text: string; jobs: number }[]) => (
    <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map((i) => <li key={i.key}><Link href={i.href} className="text-brand-700 hover:underline">{i.text}</Link> <span className="text-muted">({i.jobs})</span></li>)}
    </ul>
  );
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-brand-800">Jobs by role and city</h1>
        <p className="mt-1 text-muted">Pick a role, a city, or both. <Link href="/jobs" className="underline">See all open jobs</Link></p>
      </div>
      {!d ? <Alert tone="warn">This page is taking longer than usual. Please reload it in a minute.</Alert> : !d.roles.length && !d.cities.length ? <Card><p className="text-sm text-muted">There are too few open jobs to group right now.</p></Card> : <>
        {d.pairs.length > 0 && <Card title="Role and city">{links(d.pairs.map((p: any) => ({ key: `${p.role.slug}/${p.city.slug}`, href: jobPagePath(p.role.slug, p.city.slug), text: `${p.role.name}${p.city.name.startsWith("Remote") ? `, ${p.city.name}` : ` in ${p.city.name}`}`, jobs: p.jobs })))}</Card>}
        {d.roles.length > 0 && <Card title="Role">{links(d.roles.map((r: any) => ({ key: r.slug, href: jobPagePath(r.slug), text: r.name, jobs: r.jobs })))}</Card>}
        {d.cities.length > 0 && <Card title="City">{links(d.cities.map((c: any) => ({ key: c.slug, href: jobPagePath(null, c.slug), text: c.name, jobs: c.jobs })))}</Card>}
      </>}
    </div>
  );
}
