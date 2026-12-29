import { JobPageView, jobPageIntro, jobPageTitle } from "@/components/JobPageView";
import { qs } from "./api";
import { jobPagePath } from "./links";
import { JsonLd, breadcrumbs, loadPublic, pageMeta } from "./public-page";

type Search = Promise<Record<string, string | string[] | undefined>>;
async function load(role: string | undefined, city: string | undefined, search: Search) {
  const raw = (await search).page;
  const page = /^[1-9]\d{0,2}$/.test(String(raw)) ? Number(raw) : 1;
  return { page, d: await loadPublic(`/seo/job-page?${qs({ role, city, page: page > 1 ? page : undefined })}`, { everyone: true }) };
}

/** Title and page for /jobs/roles/<role>, /jobs/roles/<role>/<city> and /jobs/cities/<city>. */
export async function jobPageMeta(role: string | undefined, city: string | undefined, search: Search) {
  const { page, d } = await load(role, city, search);
  const path = jobPagePath(role, city) + (page > 1 ? `?page=${page}` : "");
  if (!d) return pageMeta({ title: "Jobs · Cohort", path });
  return pageMeta({ title: `${jobPageTitle(d)}: ${d.total} open${page > 1 ? `, page ${page}` : ""} · Cohort`, description: jobPageIntro(d), path, index: d.listed });
}
export async function JobPage({ role, city, search }: { role?: string; city?: string; search: Search }) {
  const { d } = await load(role, city, search);
  return <>
    {d && <JsonLd data={breadcrumbs([["Jobs", "/jobs"], ...(d.role && d.city ? [[`${d.role.name} jobs`, jobPagePath(d.role.slug)] as [string, string]] : []), [jobPageTitle(d), jobPagePath(role, city)]])} />}
    <JobPageView d={d} />
  </>;
}
