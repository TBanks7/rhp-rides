"use client";

/**
 * A button that asks "are you sure?" first. For cancelling and signing out.
 * Uses the browser's own dialog, which handles focus and the Escape key.
 */
import { useId, useRef, type ReactNode } from "react";
import { Button } from "./button";
import type { ButtonLook } from "./button-styles";
import { SubmitButton } from "./submit-button";

type ConfirmButtonProps = {
  label: string;
  look?: ButtonLook;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  /** The way out, such as "Keep my ride". */
  keepLabel: string;
  action: (form: FormData) => Promise<void>;
  /** Hidden values to send along. */
  fields?: Record<string, string>;
};

export function ConfirmButton({
  label,
  look = "danger",
  title,
  children,
  confirmLabel,
  busyLabel,
  keepLabel,
  action,
  fields = {},
}: ConfirmButtonProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  async function confirm(form: FormData) {
    await action(form);
    dialog.current?.close();
  }

  return (
    <>
      <Button look={look} onClick={() => dialog.current?.showModal()}>
        {label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[calc(100%-2.5rem)] max-w-sm rounded-card bg-surface p-6 text-ink shadow-float backdrop:bg-ink/40"
      >
        <h2 id={titleId} className="text-title">
          {title}
        </h2>
        <div className="mt-2 text-ink-soft">{children}</div>
        <form action={confirm} className="mt-6">
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <SubmitButton look="danger" busyLabel={busyLabel}>
            {confirmLabel}
          </SubmitButton>
        </form>
        <Button look="text" className="mt-2" onClick={() => dialog.current?.close()}>
          {keepLabel}
        </Button>
      </dialog>
    </>
  );
}
