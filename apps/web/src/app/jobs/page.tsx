import { JobsView } from "@/components/JobsView";
import { Seed } from "@/components/Seed";
import { qs } from "@/lib/api";
import { loadPublic, pageMeta } from "@/lib/public-page";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const pageNo = (v: unknown) => (/^[1-9]\d{0,3}$/.test(String(v)) ? Number(v) : 1);

export async function generateMetadata({ searchParams }: Props) {
  const sp = await searchParams;
  const n = pageNo(sp.page);
  const filtered = Object.keys(sp).some((k) => k !== "page");
  return pageMeta({
    title: `Jobs in India with clear terms${n > 1 ? `, page ${n}` : ""} · Cohort`,
    description: "Open jobs from company career pages and verified companies. See the location, work mode and experience needed before you apply.",
    path: n > 1 && !filtered ? `/jobs?page=${n}` : "/jobs",
    index: !filtered, // searches are endless; the role and city pages are the ones to list
  });
}

export default async function Page({ searchParams }: Props) {
  const sp = await searchParams;
  const one = Object.fromEntries(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
  // Only the plain list is read ahead; searches load in the browser.
  const path = `/jobs?${qs({ page: one.page })}`;
  const data = one.locationId && one.roleId ? null : await loadPublic(path);
  return <Seed data={data ? { [path]: data } : {}}><JobsView /></Seed>;
}
