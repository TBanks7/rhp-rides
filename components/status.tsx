/**
 * How a ride is going, as an icon and words.
 * The words stay in the main text colour and only the small icon is coloured,
 * so a page with several rides stays calm.
 */
import { Car, CircleCheck, CircleX, Clock, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type StatusKind = "waiting" | "confirmed" | "moving" | "problem" | "ended";

const KINDS: Record<StatusKind, { icon: LucideIcon; color: string }> = {
  waiting: { icon: Clock, color: "text-warning" },
  confirmed: { icon: CircleCheck, color: "text-success" },
  moving: { icon: Car, color: "text-ink" },
  problem: { icon: TriangleAlert, color: "text-danger" },
  ended: { icon: CircleX, color: "text-ink-soft" },
};

export function Status({ kind, children }: { kind: StatusKind; children: ReactNode }) {
  const { icon: Icon, color } = KINDS[kind];
  return (
    <span className="flex items-start gap-2.5">
      <Icon aria-hidden strokeWidth={1.75} className={`mt-0.5 size-5 shrink-0 ${color}`} />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
