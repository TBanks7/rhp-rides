"use client";

/** An on and off switch, with the whole line tappable. */
import type { ReactNode } from "react";

type SwitchProps = {
  label: string;
  detail?: ReactNode;
  isOn: boolean;
  busy?: boolean;
  /** Left out when the switch sends a form. */
  onClick?: () => void;
};

export function Switch({ label, detail, isOn, busy = false, onClick }: SwitchProps) {
  return (
    <button
      type={onClick ? "button" : "submit"}
      role="switch"
      aria-checked={isOn}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) event.preventDefault();
        else onClick?.();
      }}
      className="group flex min-h-12 w-full cursor-pointer items-center justify-between gap-4 py-3 text-left aria-disabled:cursor-progress"
    >
      <span className="min-w-0">
        {label}
        {detail && <span className="block text-small text-ink-soft">{detail}</span>}
      </span>
      <span
        aria-hidden
        className="flex h-7 w-12 shrink-0 items-center rounded-full border border-line-strong bg-surface px-0.5 transition-colors group-aria-checked:border-primary group-aria-checked:bg-primary group-aria-disabled:opacity-50"
      >
        <span className="size-5 rounded-full bg-line-strong transition-transform group-aria-checked:translate-x-5 group-aria-checked:bg-surface" />
      </span>
    </button>
  );
}
