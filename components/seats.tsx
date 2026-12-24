/**
 * Seats: the app's signature. A filled seat is a person and an outlined seat
 * is room for one more. The same shapes appear on driver cards, the board and
 * the seat picker.
 */

/**
 * One car seat, seen from the side. The details matter at this size: from the
 * front it looks like a person, and without the headrest it looks like a boot.
 */
function Seat({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 26 28"
      strokeWidth="1.5"
      strokeLinejoin="round"
      className={`h-auto w-5.5 shrink-0 ${
        filled ? "fill-primary stroke-primary" : "fill-none stroke-line-strong"
      }`}
    >
      <rect x="1.5" y="1.5" width="7" height="5" rx="2.2" transform="rotate(-6 5 4)" />
      <path d="M4.6 9h3.2a2.6 2.6 0 0 1 2.6 2.3l.5 4.4a1.6 1.6 0 0 0 1.6 1.4h8.3a3.7 3.7 0 0 1 3.7 3.7v2a3.7 3.7 0 0 1-3.7 3.7H8.2a4.4 4.4 0 0 1-4.4-3.9L2.4 11.5a2.3 2.3 0 0 1 2.2-2.5Z" />
    </svg>
  );
}

type SeatRowProps = {
  filled: number;
  empty: number;
  className?: string;
};

/** Just the shapes. Screen readers skip them, so always put words beside them. */
export function SeatRow({ filled, empty, className = "" }: SeatRowProps) {
  return (
    <span aria-hidden="true" className={`flex flex-wrap gap-1 ${className}`}>
      {Array.from({ length: filled + empty }, (_, index) => (
        <Seat key={index} filled={index < filled} />
      ))}
    </span>
  );
}

/** "1 seat free", "3 seats free" or "Full". */
export function seatsFreeText(free: number): string {
  if (free <= 0) return "Full";
  return `${free} ${free === 1 ? "seat" : "seats"} free`;
}

/** A car's seats with the words that go with them. */
export function Seats({ taken, total }: { taken: number; total: number }) {
  const free = Math.max(total - taken, 0);
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <SeatRow filled={taken} empty={free} />
      <span className="text-ink-soft">{seatsFreeText(free)}</span>
      <span className="sr-only">
        , {taken} of {total} taken
      </span>
    </p>
  );
}
