import { pageMeta } from "@/lib/public-page";

export const metadata = pageMeta({ title: "Log in to Cohort", description: "Log in to your Cohort account.", path: "/login" });
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
