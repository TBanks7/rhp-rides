/** Moving to the Home Screen app: shows a code to someone we know, or takes one from someone we don't. */
import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/button-styles";
import { EnterCode, ShowCode } from "@/components/code-forms";
import { getPerson } from "@/lib/auth";
import { getMyDetails } from "@/lib/rider";

export const metadata: Metadata = { title: "Code" };

export default async function CodePage() {
  const viewer = await getPerson();
  const firstName = viewer && (await getMyDetails(viewer)).firstName;
  return (
    <>
      <h1 className="text-heading">{viewer ? `A code for ${firstName}` : "Enter a code"}</h1>
      <p className="mt-2 mb-8 text-ink-soft">
        {viewer
          ? "Use it to sign in to the app on your Home Screen, or on another phone. Open the app there and tap Enter a code."
          : "Open this app where it already knows you, such as Safari. Go to My details and tap Get a code."}
      </p>
      {viewer ? <ShowCode /> : <EnterCode />}
      <Link href="/" className={`${buttonClasses("text")} mt-2`}>
        Go to the home page
      </Link>
    </>
  );
}
