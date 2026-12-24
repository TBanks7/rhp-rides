/** Where private links lead: /go#<secret>. */
import type { Metadata } from "next";
import { checkLink, continueWithLink } from "@/actions/link";
import { LinkOpener } from "@/components/link-opener";

export const metadata: Metadata = { title: "Your private link" };

export default function GoPage() {
  return <LinkOpener check={checkLink} action={continueWithLink} />;
}
