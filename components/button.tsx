"use client";

/** A button that can show it is busy. The looks are in button-styles.ts. */
import { LoaderCircle } from "lucide-react";
import type { ComponentProps, MouseEvent } from "react";
import { buttonClasses, type ButtonLook } from "./button-styles";

type ButtonProps = ComponentProps<"button"> & {
  look?: ButtonLook;
  /** Working on it: shows progress and ignores further taps. */
  busy?: boolean;
  /** What to say while busy, such as "Requesting your ride". */
  busyLabel?: string;
};

export function Button({
  look = "main",
  busy = false,
  busyLabel,
  className = "",
  type = "button",
  onClick,
  children,
  ...rest
}: ButtonProps) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // Stops a double tap from sending the same request twice.
    if (busy) event.preventDefault();
    else onClick?.(event);
  }

  return (
    <button
      {...rest}
      type={type}
      onClick={handleClick}
      // Not the "disabled" attribute: that would drop keyboard focus, and
      // screen readers would lose their place.
      aria-disabled={busy || undefined}
      className={`${buttonClasses(look)} cursor-pointer disabled:cursor-not-allowed disabled:border-transparent disabled:bg-line disabled:text-ink-soft aria-disabled:cursor-progress ${className}`}
    >
      {busy && <LoaderCircle aria-hidden className="size-5 shrink-0 animate-spin" />}
      {busy ? (busyLabel ?? children) : children}
    </button>
  );
}
