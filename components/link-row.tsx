/**
 * A large tappable line that leads somewhere, with a hairline beneath it.
 * Used for the main choices on the home page.
 */
import { ArrowRight } from "lucide-react";
import Link from "next/link";

type LinkRowProps = { href: string; title: string; detail: string };

export function LinkRow({ href, title, detail }: LinkRowProps) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between gap-4 border-b border-line py-5"
    >
      <span className="min-w-0">
        <span className="block text-title font-medium">{title}</span>
        <span className="block text-ink-soft">{detail}</span>
      </span>
      <ArrowRight
        aria-hidden
        strokeWidth={1.5}
        className="size-5 shrink-0 transition-transform group-hover:translate-x-1"
      />
    </Link>
  );
}
