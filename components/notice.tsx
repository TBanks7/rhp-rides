/** A calm note about something worth knowing before going on. */
import { Info } from "lucide-react";
import type { ReactNode } from "react";

export function Notice({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex gap-3 border-y border-line py-4 ${className}`}>
      <Info aria-hidden strokeWidth={1.75} className="mt-0.5 size-5 shrink-0 text-warning" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
