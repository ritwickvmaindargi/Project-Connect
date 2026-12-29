import type { MetadataRoute } from "next";
import { ARTICLES } from "@/content/articles";
import { companyPath, coursePath, jobPagePath, jobPath, personPath, postPath } from "@/lib/links";
import { abs, readPublic } from "@/lib/public-page";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every public page Google may list (GS2). If the API is down this fails, so Google keeps the last map instead of a short one. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const r = await readPublic("/seo/sitemap", 3600, 50000);
  if (r.state !== "ok") throw new Error("The API is not answering");
  const d = r.data;
  const page = (path: string, at?: string | null) => ({ url: abs(path), ...(at ? { lastModified: at } : {}) });
  const articles = ARTICLES.filter((a) => a.publishedOn);
  return [
    ...["/", "/jobs", "/jobs/explore", "/courses", "/signup", "/privacy", "/terms", "/delete-account", ...(articles.length ? ["/blog"] : [])].map((p) => page(p)),
    ...articles.map((a) => page(`/blog/${a.slug}`, a.publishedOn)),
    ...d.jobPages.pairs.map((p: any) => page(jobPagePath(p.role.slug, p.city.slug))),
    ...d.jobPages.roles.map((p: any) => page(jobPagePath(p.slug))),
    ...d.jobPages.cities.map((p: any) => page(jobPagePath(null, p.slug))),
    ...d.jobs.map((j: any) => page(jobPath({ id: j.id, title: j.title, employerName: j.company, locations: j.city ? [{ name: j.city }] : [] }), j.at)),
    ...d.companies.map((c: any) => page(companyPath(c))),
    ...d.courses.flatMap((c: any) => [page(coursePath(c), c.at), page(`${coursePath(c)}/chapters/1`, c.at)]),
    ...d.posts.map((p: any) => page(postPath(p), p.at)),
    ...d.people.map((p: any) => page(personPath(p))),
  ];
}
