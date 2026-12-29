import { HomeView } from "@/components/HomeView";
import { Seed } from "@/components/Seed";
import { JsonLd, abs, isSignedIn, pageMeta } from "@/lib/public-page";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata = pageMeta({
  title: "Cohort (ProCohort): the verified professional network",
  description: "Cohort is a calm, ad-free professional network where companies confirm your work history. Share your work, learn, and find jobs that tell you where you stand.",
  path: "/",
});

export default async function Home() {
  return (
    <Seed guest={!(await isSignedIn())}>
      <JsonLd data={{ "@graph": [
        { "@type": "Organization", "@id": abs("/#organization"), name: SITE_NAME, alternateName: "ProCohort", legalName: "Mediahoop", url: SITE_URL, logo: abs("/apple-icon.png") },
        { "@type": "WebSite", "@id": abs("/#website"), name: SITE_NAME, alternateName: ["ProCohort", "Cohort professional network"], url: SITE_URL, publisher: { "@id": abs("/#organization") } },
      ] }} />
      <HomeView />
    </Seed>
  );
}
