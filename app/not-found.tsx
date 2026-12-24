/** Shown for a page, or a record, that does not exist or is not yours to see. */
import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/button-styles";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <h1 className="text-heading">We can&rsquo;t find that page</h1>
      <p className="mt-2 text-ink-soft">
        The link may be old or incomplete. This Sunday&rsquo;s rides are on the home page.
      </p>
      <Link href="/" className={`${buttonClasses("main")} mt-8`}>
        Go to the home page
      </Link>
    </>
  );
}
