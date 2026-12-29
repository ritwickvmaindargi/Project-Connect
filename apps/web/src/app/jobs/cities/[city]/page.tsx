import { JobPage, jobPageMeta } from "@/lib/job-page";

type Props = { params: Promise<{ city: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: Props) { const p = await params; return jobPageMeta(undefined, p.city, searchParams); }
export default async function Page({ params, searchParams }: Props) { const p = await params; return <JobPage city={p.city} search={searchParams} />; }
