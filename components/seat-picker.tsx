"use client";

/**
 * Picks a small number with two buttons, and draws it as seats.
 * Used for "How many people?" (filled) and "How many empty seats?" (outlined).
 */
import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import { SeatRow } from "./seats";

const UNITS = {
  people: ["person", "people"],
  "empty seats": ["empty seat", "empty seats"],
} as const;

type SeatPickerProps = {
  name: string;
  label: string;
  counting: keyof typeof UNITS;
  min?: number;
  max: number;
  defaultValue?: number;
  className?: string;
};

const stepButton =
  "flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-strong text-ink transition-colors hover:bg-line active:bg-line aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:text-line-strong aria-disabled:hover:bg-transparent";

export function SeatPicker({
  name,
  label,
  counting,
  min = 1,
  max,
  defaultValue = min,
  className = "",
}: SeatPickerProps) {
  const [count, setCount] = useState(defaultValue);
  const labelId = useId();
  const [one, many] = UNITS[counting];
  const isPeople = counting === "people";

  // Staying inside the limits here, rather than disabling the button, keeps
  // keyboard focus where it is when someone reaches the end.
  const step = (change: number) =>
    setCount((current) => Math.min(max, Math.max(min, current + change)));

  return (
    <div role="group" aria-labelledby={labelId} className={className}>
      <p id={labelId} className="text-small font-medium">
        {label}
      </p>
      <input type="hidden" name={name} value={count} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface p-4">
        <div className="min-w-0">
          <output aria-live="polite">
            {count} {count === 1 ? one : many}
          </output>
          <SeatRow
            filled={isPeople ? count : 0}
            empty={isPeople ? 0 : count}
            className="mt-1.5"
          />
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="One fewer"
            aria-disabled={count <= min || undefined}
            onClick={() => step(-1)}
            className={stepButton}
          >
            <Minus aria-hidden strokeWidth={1.5} className="size-5" />
          </button>
          <button
            type="button"
            aria-label="One more"
            aria-disabled={count >= max || undefined}
            onClick={() => step(1)}
            className={stepButton}
          >
            <Plus aria-hidden strokeWidth={1.5} className="size-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
