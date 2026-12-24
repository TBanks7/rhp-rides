/**
 * A white panel for one thing: one ride, one car, one person.
 * Do not put a card inside a card. Use a divider instead.
 */
import type { ReactNode } from "react";

type CardProps = {
  title?: ReactNode;
  /** Choose the level that follows the heading above it on the page. */
  headingLevel?: 2 | 3 | 4;
  className?: string;
  children: ReactNode;
};

export function Card({ title, headingLevel = 2, className = "", children }: CardProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <section className={`rounded-card bg-surface p-5 ${className}`}>
      {title && <Heading className="mb-3 text-title">{title}</Heading>}
      {children}
    </section>
  );
}
