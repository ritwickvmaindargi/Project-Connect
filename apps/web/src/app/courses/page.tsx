import { CoursesView } from "@/components/CoursesView";
import { Seed } from "@/components/Seed";
import { coursePath } from "@/lib/links";
import { JsonLd, abs, isSignedIn, loadPublic, pageMeta } from "@/lib/public-page";

export const metadata = pageMeta({
  title: "Online courses with a timed exam and certificate · Cohort",
  description: "Learn at your own pace, pass a timed exam, and earn a badge and certificate anyone can check. The first chapter of every course is free to read.",
  path: "/courses",
});

export default async function Page() {
  const data = await loadPublic("/courses?view=all");
  return (
    <Seed guest={!(await isSignedIn())} data={data ? { "/courses?view=all": data } : {}}>
      {/* Google shows a course list from three courses up. */}
      {data?.items.length >= 3 && <JsonLd data={{ "@type": "ItemList", itemListElement: data.items.map((c: any, i: number) => ({ "@type": "ListItem", position: i + 1, url: abs(coursePath(c)) })) }} />}
      <CoursesView />
    </Seed>
  );
}
