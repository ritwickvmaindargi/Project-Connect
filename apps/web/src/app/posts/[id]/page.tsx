import { PostView } from "@/components/PostView";
import { Seed } from "@/components/Seed";
import { idFrom, postPath } from "@/lib/links";
import { JsonLd, abs, clip, loadPublic, pageMeta } from "@/lib/public-page";

type Props = { params: Promise<{ id: string }> };
const load = async (p: Props) => { const id = encodeURIComponent(idFrom((await p.params).id)); return { id, p: await loadPublic(`/posts/${id}`) }; };

export async function generateMetadata(props: Props) {
  const { id, p } = await load(props);
  if (!p) return pageMeta({ title: "Post · Cohort", path: `/posts/${id}` });
  const title = p.title ?? `${p.author.name}: ${clip(p.body || p.achievement?.name || p.achievement?.degree || "a post", 60)}`;
  return pageMeta({ title: `${title} · Cohort`, description: p.excerpt || p.body || `${p.author.name} on Cohort`, path: postPath(p), image: p.coverUrl, type: "article", index: !!p.googleListed });
}

export default async function Page(props: Props) {
  const { id, p } = await load(props);
  return (
    <Seed key={id} data={p ? { [`/posts/${id}`]: p } : {}}>
      {p?.googleListed && p.type === "blog" && <JsonLd data={{ "@type": "BlogPosting", headline: p.title, datePublished: p.publishedAt, dateModified: p.editedAt ?? p.publishedAt, url: abs(postPath(p)),
        ...(p.coverUrl ? { image: abs(p.coverUrl) } : {}), author: { "@type": "Organization", name: p.author.name, url: abs(`/companies/${p.author.id}`) } }} />}
      <PostView />
    </Seed>
  );
}
