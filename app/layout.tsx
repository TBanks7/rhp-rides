/** The frame around every page: font, language and the app name. */
import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { APP_NAME, CANVAS_COLOUR, CHURCH_NAME } from "@/lib/site";
import "./globals.css";

// next/font downloads this at build time and serves it from our own site, so
// visitors' phones never contact Google.
const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree" });

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: `Rides to church for ${CHURCH_NAME}, Peterborough.`,
  robots: { index: false, follow: false },
  // On an iPhone, the Home Screen icon opens the app without Safari's bars.
  // Notifications only work there that way.
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "default" },
};

// Zooming stays allowed. Some people need it.
export const viewport: Viewport = { themeColor: CANVAS_COLOUR };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Forces every page to be built per request. The Content Security Policy in
  // proxy.ts puts a new random value on each one, which a pre-built page
  // could not have.
  await connection();

  return (
    <html lang="en-CA" className={figtree.variable}>
      <body className="group/body min-h-dvh">
        <header className="mx-auto flex max-w-md px-5 pt-3 group-has-data-wide/body:max-w-5xl">
          <Link href="/" className="inline-flex min-h-12 items-center font-medium">
            {APP_NAME}
          </Link>
        </header>
        {/* The board marks itself data-wide to use a laptop's full width. */}
        <main className="mx-auto max-w-md px-5 pt-8 pb-20 has-data-wide:max-w-5xl">
          {children}
        </main>
      </body>
    </html>
  );
}
