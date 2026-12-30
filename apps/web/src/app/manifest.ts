import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/site";

/** Describes the site as an installable app (DECISIONS AP5). The Android app in apps/android opens the same site. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: SITE_NAME, short_name: SITE_NAME, description: "The verified professional network.", lang: "en-IN",
    start_url: "/", scope: "/", display: "standalone", theme_color: "#0f3b3a", background_color: "#ffffff", categories: ["business", "social"],
    icons: [
      { src: "/app-icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/app-icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/app-icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
