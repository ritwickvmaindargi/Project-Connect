import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { ARTICLES } from "@/content/articles";
import { fmtDate } from "@/lib/api";
import { pageMeta } from "@/lib/public-page";

export const metadata = pageMeta({ title: "Career articles · Cohort", description: "Short, practical articles about work in India: notice periods, job applications and proving your work history.", path: "/blog" });

/** Opens once the first article is approved (GS9). */
export default function Blog() {
  const items = ARTICLES.filter((a) => a.publishedOn).sort((a, b) => b.publishedOn!.localeCompare(a.publishedOn!));
  if (!items.length) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold text-brand-800">Career articles</h1>
      {items.map((a) => <Card key={a.slug}><h2 className="text-lg font-semibold"><Link href={`/blog/${a.slug}`} className="text-brand-700 hover:underline">{a.title}</Link></h2><p className="mt-1 text-sm text-muted">{a.description}</p><p className="mt-2 text-xs text-muted">{a.author} · {fmtDate(a.publishedOn)}</p></Card>)}
    </div>
  );
}
