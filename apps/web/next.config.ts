import type { NextConfig } from "next";

const API = process.env.API_URL ?? "http://localhost:4000";

// Pages for signed-in people, and one-off links. They stay out of Google (DECISIONS GS2).
const PRIVATE = [
  "me", "settings", "messages", "notifications", "applications", "referrals", "recommendations", "invite", "invites", "admin", "search",
  "forgot-password", "reset-password", "verify-email", "job-alerts", "certificates", "jobs/saved", "companies/new",
];
const noindex = [{ key: "X-Robots-Tag", value: "noindex" }];

const config: NextConfig = {
  transpilePackages: ["@connect/shared"],
  // The browser talks to the API through /api on the same origin, so the session cookie is first-party.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/:path*` }];
  },
  // One main address: the old vercel.app one sends people and search engines to procohort.com.
  async redirects() {
    return [{ source: "/:path((?!api/).*)", has: [{ type: "host", value: "project-connect-blond-phi.vercel.app" }], destination: "https://procohort.com/:path", permanent: true }];
  },
  async headers() {
    return [
      ...PRIVATE.map((p) => ({ source: `/${p}/:path*`, headers: noindex })),
      { source: "/companies/:id/:tab(manage|blogs)/:path*", headers: noindex },
      { source: "/courses/:id/exam", headers: noindex },
    ];
  },
};
export default config;
