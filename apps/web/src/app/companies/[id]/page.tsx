import { CompanyView } from "@/components/CompanyView";
import { Seed } from "@/components/Seed";
import { companyPath, idFrom } from "@/lib/links";
import { JsonLd, breadcrumbs, loadPublic, pageMeta } from "@/lib/public-page";
import { LABELS } from "@connect/shared";

type Props = { params: Promise<{ id: string }> };
const load = async (p: Props) => { const id = encodeURIComponent(idFrom((await p.params).id)); return { id, c: await loadPublic(`/companies/${id}`) }; };

export async function generateMetadata(props: Props) {
  const { id, c } = await load(props);
  if (!c) return pageMeta({ title: "Company · Cohort", path: `/companies/${id}` });
  const jobs = c.openJobs ? `${c.openJobs} open job${c.openJobs === 1 ? "" : "s"}` : null;
  return pageMeta({
    title: `${c.name}: ${jobs ? "jobs, " : ""}policies and verified employees · Cohort`,
    description: [`${c.name}${c.hqLocation?.name ? `, ${c.hqLocation.name}` : ""}. ${LABELS.industry[c.industry as keyof typeof LABELS.industry] ?? ""}, ${c.sizeBand} employees.`, jobs && `${jobs} on Cohort.`, c.about].filter(Boolean).join(" "),
    path: companyPath(c), index: !!c.googleListed,
  });
}

export default async function Page(props: Props) {
  const { id, c } = await load(props);
  const jobs = c ? await loadPublic<any[]>(`/companies/${id}/jobs`) : null;
  return (
    <Seed key={id} data={{ ...(c ? { [`/companies/${id}`]: c } : {}), ...(jobs ? { [`/companies/${id}/jobs`]: jobs } : {}) }}>
      {c?.googleListed && <JsonLd data={breadcrumbs([["Companies", "/search"], [c.name, companyPath(c)]])} />}
      <CompanyView />
    </Seed>
  );
}
