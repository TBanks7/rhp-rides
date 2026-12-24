/** The coordinator's heading and links. Marks the page as wide, for laptops. */
import Link from "next/link";
import type { ReactNode } from "react";
import { getPerson } from "@/lib/auth";
import { getDriverStatus } from "@/lib/drivers";

const LINKS = [
  { href: "/board", label: "Board" },
  { href: "/board/add", label: "Add a request" },
  { href: "/board/people", label: "People" },
  { href: "/board/settings", label: "Settings" },
];

type BoardFrameProps = {
  title: string;
  detail?: ReactNode;
  /** Forms are easier to read in a narrow column, even on a laptop. */
  isNarrow?: boolean;
  children: ReactNode;
};

export async function BoardFrame({ title, detail, isNarrow, children }: BoardFrameProps) {
  // The coordinator may drive too, and be signed in as a driver on this device.
  const person = await getPerson();
  const drives = person !== null && (await getDriverStatus(person)).status !== "none";
  const links = drives ? [...LINKS, { href: "/drive", label: "My driving" }] : LINKS;
  return (
    <div data-wide={isNarrow ? undefined : true}>
      <nav aria-label="Coordinator" className="-mt-4 mb-6 flex flex-wrap gap-x-4 sm:gap-x-6">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="inline-flex min-h-12 items-center text-ink-soft hover:text-ink"
          >
            {link.label}
          </Link>
        ))}
      </nav>
      <h1 className="text-heading">{title}</h1>
      {detail && <div className="mt-2 text-ink-soft">{detail}</div>}
      {children}
    </div>
  );
}
