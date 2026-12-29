import { JobPage, jobPageMeta } from "@/lib/job-page";

type Props = { params: Promise<{ role: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: Props) { const p = await params; return jobPageMeta(p.role, undefined, searchParams); }
export default async function Page({ params, searchParams }: Props) { const p = await params; return <JobPage role={p.role} search={searchParams} />; }
