import type { Metadata } from "next";
import "./globals.css";
import "./prose.css";
import { CelebrationPopup } from "@/components/Celebration";
import { Nav } from "@/components/Nav";
import { ProfileViewsNotice } from "@/components/profile-views";
import { GoogleListingNotice } from "@/components/google-listing";
import { ARTICLES } from "@/content/articles";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { SessionProvider } from "@/lib/session";

export const metadata: Metadata = { metadataBase: new URL(SITE_URL), title: SITE_NAME, description: "The verified professional network.", applicationName: SITE_NAME };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <SessionProvider>
          <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
          <Nav />
          <ProfileViewsNotice />
          <GoogleListingNotice />
          <CelebrationPopup />
          <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
          <footer className="mt-8 border-t border-line bg-white">
            <div className="mx-auto max-w-5xl px-4 py-6 text-xs text-muted">
              <a href="/jobs/explore" className="underline hover:text-brand-700">Jobs by role and city</a> · <a href="/courses" className="underline hover:text-brand-700">Courses</a> · {ARTICLES.some((a) => a.publishedOn) && <><a href="/blog" className="underline hover:text-brand-700">Articles</a> · </>}<a href="/terms" className="underline hover:text-brand-700">Terms</a> · <a href="/privacy" className="underline hover:text-brand-700">Privacy</a> · Cohort
            </div>
          </footer>
        </SessionProvider>
      </body>
    </html>
  );
}
