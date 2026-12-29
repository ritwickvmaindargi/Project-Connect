import type { MetadataRoute } from "next";
import { abs } from "@/lib/public-page";

/**
 * Search engines read whole pages, so they do not need the API; keeping them out also keeps comments and recommendations by people
 * who are not listed off Google (GS7). Private pages are open here but marked noindex (next.config.ts): a page blocked here could
 * still be listed by its address alone.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/", "/api/media/"], disallow: "/api/" }, sitemap: abs("/sitemap.xml") };
}
