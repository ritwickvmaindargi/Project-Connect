import { CertificateView } from "@/components/CertificateView";
import { Seed } from "@/components/Seed";
import { loadPublic, pageMeta } from "@/lib/public-page";

type Props = { params: Promise<{ code: string }> };
const load = async (p: Props) => { const code = (await p.params).code; return { code, c: await loadPublic(`/certificates/${code}`) }; };

/** Certificates open from a link and show a good card when shared, but stay off Google. */
export async function generateMetadata(props: Props) {
  const { code, c } = await load(props);
  return pageMeta({ title: c ? `${c.holder.name} passed ${c.course.title} · Cohort certificate` : "Certificate · Cohort", description: "Check this certificate on Cohort.", path: `/certificates/${code}`, index: false });
}
export default async function Page(props: Props) {
  const { code, c } = await load(props);
  return <Seed key={code} data={c ? { [`/certificates/${code}`]: c } : {}}><CertificateView /></Seed>;
}
