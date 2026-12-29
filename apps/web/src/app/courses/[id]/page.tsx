import { CourseView } from "@/components/CourseView";
import { Seed } from "@/components/Seed";
import { coursePath, idFrom } from "@/lib/links";
import { JsonLd, abs, breadcrumbs, loadPublic, pageMeta } from "@/lib/public-page";
import { SITE_NAME, SITE_URL } from "@/lib/site";

type Props = { params: Promise<{ id: string }> };
const load = async (p: Props) => { const id = encodeURIComponent(idFrom((await p.params).id)); return { id, c: await loadPublic(`/courses/${id}`) }; };

export async function generateMetadata(props: Props) {
  const { id, c } = await load(props);
  if (!c) return pageMeta({ title: "Course · Cohort", path: `/courses/${id}` });
  return pageMeta({ title: `${c.title}: ${c.free ? "free " : ""}online course with certificate · Cohort`, description: c.summary, path: coursePath(c), image: c.coverUrl, index: c.status === "published" });
}

export default async function Page(props: Props) {
  const { id, c } = await load(props);
  return (
    <Seed key={id} data={c ? { [`/courses/${id}`]: c } : {}}>
      {c?.status === "published" && <>
        <JsonLd data={{ "@type": "Course", name: c.title, description: c.summary, url: abs(coursePath(c)), provider: { "@type": "Organization", name: SITE_NAME, sameAs: SITE_URL } }} />
        <JsonLd data={breadcrumbs([["Courses", "/courses"], [c.title, coursePath(c)]])} />
      </>}
      <CourseView />
    </Seed>
  );
}
