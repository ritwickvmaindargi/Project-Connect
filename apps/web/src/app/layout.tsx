import type { Metadata } from "next";
import "./globals.css";
import "./prose.css";
import { Nav } from "@/components/Nav";
import { SessionProvider } from "@/lib/session";

export const metadata: Metadata = { title: "Connect", description: "Verified work history, transparent jobs." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <SessionProvider>
          <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
          <Nav />
          <main id="main" className="mx-auto max-w-5xl px-4 py-8">{children}</main>
          <footer className="mx-auto max-w-5xl px-4 pb-8 text-xs text-muted">
            <a href="/terms" className="underline">Terms</a> · <a href="/privacy" className="underline">Privacy</a> · Connect (working title)
          </footer>
        </SessionProvider>
      </body>
    </html>
  );
}
