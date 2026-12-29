import { ProfileView } from "@/components/ProfileView";
import { Seed } from "@/components/Seed";
import { idFrom, personPath } from "@/lib/links";
import { JsonLd, abs, loadPublic, pageMeta } from "@/lib/public-page";

type Props = { params: Promise<{ id: string }> };
const load = async (props: Props) => {
  const id = encodeURIComponent(idFrom((await props.params).id));
  const p = await loadPublic(`/users/${id}`);
  // Recommendations name the people who wrote them, who may keep themselves off Google (GS7). The browser adds them for people.
  return { id, p: p && { ...p, highlightedRecommendations: [] } };
};

export async function generateMetadata(props: Props) {
  const { id, p } = await load(props);
  if (!p) return pageMeta({ title: "Profile · Cohort", path: `/people/${id}` });
  const work = p.currentJob ? `${p.currentJob.title} at ${p.currentJob.company.name}` : p.primaryRole?.name;
  return pageMeta({
    title: `${p.name}${work ? `, ${work}` : ""} · Cohort`,
    description: [p.headline, p.location?.name, p.summary].filter(Boolean).join(". ") || `${p.name}'s professional profile on Cohort.`,
    path: personPath(p), image: p.avatarUrl, type: "profile", index: !!p.googleListed,
  });
}

export default async function Page(props: Props) {
  const { id, p } = await load(props);
  return (
    <Seed key={id} data={p ? { [`/users/${id}`]: p } : {}}>
      {p?.googleListed && <JsonLd data={{ "@type": "ProfilePage", mainEntity: { "@type": "Person", name: p.name, identifier: p.id, url: abs(personPath(p)), ...(p.headline ? { description: p.headline } : {}), ...(p.avatarUrl ? { image: abs(p.avatarUrl) } : {}) } }} />}
      <ProfileView id={decodeURIComponent(id)} />
    </Seed>
  );
}
