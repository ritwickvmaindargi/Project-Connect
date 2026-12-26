import type { Metadata } from "next";
import "./globals.css";
import "./prose.css";
import { CelebrationPopup } from "@/components/Celebration";
import { Nav } from "@/components/Nav";
import { ProfileViewsNotice } from "@/components/profile-views";
import { SessionProvider } from "@/lib/session";

export const metadata: Metadata = { title: "Cohort", description: "The verified professional network." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <SessionProvider>
          <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
          <Nav />
          <ProfileViewsNotice />
          <CelebrationPopup />
          <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
          <footer className="mt-8 border-t border-line bg-white">
            <div className="mx-auto max-w-5xl px-4 py-6 text-xs text-muted">
              <a href="/terms" className="underline hover:text-brand-700">Terms</a> · <a href="/privacy" className="underline hover:text-brand-700">Privacy</a> · Cohort
            </div>
          </footer>
        </SessionProvider>
      </body>
    </html>
  );
}
