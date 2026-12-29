import Link from "next/link";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/posts";
import { ButtonLink } from "@/components/ui";
import { ARTICLES } from "@/content/articles";
import { fmtDate } from "@/lib/api";
import { JsonLd, abs, pageMeta } from "@/lib/public-page";
import { SITE_NAME, SITE_URL } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };
const find = async (p: Props) => { const { slug } = await p.params; return ARTICLES.find((a) => a.slug === slug && a.publishedOn) ?? notFound(); };

export async function generateMetadata(props: Props) {
  const a = await find(props);
  return pageMeta({ title: `${a.title} · Cohort`, description: a.description, path: `/blog/${a.slug}`, type: "article" });
}
export default async function Article(props: Props) {
  const a = await find(props);
  return (
    <article className="mx-auto max-w-3xl">
      <JsonLd data={{ "@type": "BlogPosting", headline: a.title, description: a.description, datePublished: a.publishedOn, url: abs(`/blog/${a.slug}`), author: { "@type": a.author === SITE_NAME ? "Organization" : "Person", name: a.author }, publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL } }} />
      <Link href="/blog" className="text-sm text-brand-700 underline">← All articles</Link>
      <h1 className="mt-3 text-3xl font-semibold text-brand-800">{a.title}</h1>
      <p className="mb-6 mt-1 text-sm text-muted">{a.author} · {fmtDate(a.publishedOn)}</p>
      <Markdown text={a.body} />
      <div className="mt-8"><ButtonLink href="/signup">Join Cohort free</ButtonLink></div>
    </article>
  );
}
