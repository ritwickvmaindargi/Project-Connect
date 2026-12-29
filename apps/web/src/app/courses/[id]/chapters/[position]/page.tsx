import { ChapterView } from "@/components/ChapterView";
import { Seed } from "@/components/Seed";
import { coursePath, idFrom } from "@/lib/links";
import { loadPublic, pageMeta } from "@/lib/public-page";

type Props = { params: Promise<{ id: string; position: string }> };
// Only chapter 1 is open to visitors (COU-08).
const load = async (p: Props) => {
  const { id: param, position } = await p.params;
  const id = encodeURIComponent(idFrom(param));
  return { id, position, ch: position === "1" ? await loadPublic(`/courses/${id}/chapters/1`) : null };
};
const plain = (md: string) => md.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`>]+/g, "");

export async function generateMetadata(props: Props) {
  const { id, position, ch } = await load(props);
  if (!ch) return pageMeta({ title: "Course chapter · Cohort", path: `/courses/${id}/chapters/${encodeURIComponent(position)}`, index: position === "1" });
  return pageMeta({ title: `${ch.title}: ${ch.course.title}, chapter 1 · Cohort`, description: plain(ch.body), path: `${coursePath(ch.course)}/chapters/1` });
}

export default async function Page(props: Props) {
  const { id, position, ch } = await load(props);
  return <Seed key={`${id}/${position}`} data={ch ? { [`/courses/${id}/chapters/1`]: ch } : {}}><ChapterView /></Seed>;
}
