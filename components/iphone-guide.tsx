/** How to put the app on an iPhone's Home Screen, the only place it may send notifications. */
import { LayoutGrid, Share, SquarePlus } from "lucide-react";
import Link from "next/link";
import type { NoticesFor } from "@/actions/notices";
import { APP_NAME } from "@/lib/site";

const STEPS = [
  { Icon: Share, title: "Tap Share", detail: "In some versions it is behind the three dots." },
  { Icon: SquarePlus, title: "Tap Add to Home Screen", detail: "Scroll down to find it." },
  {
    Icon: LayoutGrid,
    title: `Open ${APP_NAME} from its new icon`,
    detail: "Then turn notifications on there.",
  },
];

export function IphoneGuide({ who }: { who: NoticesFor }) {
  return (
    <>
      <p>An iPhone needs the app on its Home Screen first.</p>
      <ol className="mt-4 grid gap-4">
        {STEPS.map(({ Icon, title, detail }) => (
          <li key={title} className="flex gap-3">
            <Icon aria-hidden strokeWidth={1.5} className="mt-0.5 size-6 shrink-0" />
            <span className="min-w-0">
              {title}
              <span className="block text-small text-ink-soft">{detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-small text-ink-soft">
        {who === "coordinator"
          ? "It may ask for the coordinator password again."
          : "If it doesn’t know you there, come back here for a code."}
      </p>
      {who === "person" && (
        <Link
          href="/code"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Get a code
        </Link>
      )}
    </>
  );
}
