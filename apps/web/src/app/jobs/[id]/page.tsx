import { JobView } from "@/components/JobView";
import { Seed } from "@/components/Seed";
import { jobCompany, jobPosting, jobSummary, jobTitle } from "@/lib/job-posting";
import { idFrom, jobPath } from "@/lib/links";
import { JsonLd, breadcrumbs, loadPublic, pageMeta } from "@/lib/public-page";

type Props = { params: Promise<{ id: string }> };
const load = async (p: Props) => { const id = idFrom((await p.params).id); return { id, job: await loadPublic(`/jobs/${encodeURIComponent(id)}`) }; };

export async function generateMetadata(props: Props) {
  const { id, job } = await load(props);
  if (!job) return pageMeta({ title: "Job · Cohort", path: `/jobs/${id}` });
  return pageMeta({ title: `${jobTitle(job)} · Cohort`, description: jobSummary(job), path: jobPath(job), index: job.status === "open" });
}

export default async function Page(props: Props) {
  const { id, job } = await load(props);
  const label = job && jobPosting(job);
  return (
    <Seed key={id} data={job ? { [`/jobs/${id}`]: job } : {}}>
      {label && <JsonLd data={label} />}
      {job && <JsonLd data={breadcrumbs([["Jobs", "/jobs"], [`${job.title}, ${jobCompany(job)}`, jobPath(job)]])} />}
      <JobView />
    </Seed>
  );
}
