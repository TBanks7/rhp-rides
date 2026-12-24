/**
 * A text box with its label, hint and error.
 *
 * The hint and error are tied to the box, so a screen reader reads them out
 * when the person arrives at it.
 */
import { CircleAlert } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

/** An error that says how to fix the problem. Read out as soon as it appears. */
export function ErrorMessage({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-2 flex gap-1.5 text-small text-danger">
      <CircleAlert aria-hidden className="mt-0.5 size-4.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** The IDs of whichever notes are showing, for aria-describedby. */
export function describedBy(id: string, hint?: ReactNode, error?: ReactNode) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
}

type FieldProps = Omit<ComponentProps<"input">, "name"> & {
  /** Also the ID, unless you pass one because the page has several forms. */
  name: string;
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** Adds "(optional)" to the label. Fields are required unless they say so. */
  optional?: boolean;
};

export function Field({
  name,
  id = name,
  label,
  hint,
  error,
  optional,
  className = "",
  ...input
}: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-small font-medium">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-0.5 text-small text-ink-soft">
          {hint}
        </p>
      )}
      <input
        {...input}
        id={id}
        name={name}
        required={!optional}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className="mt-2 block min-h-13 w-full rounded-control border border-line-strong bg-surface px-4 py-3 placeholder:text-ink-soft aria-invalid:border-danger"
      />
      {error && <ErrorMessage id={`${id}-error`}>{error}</ErrorMessage>}
    </div>
  );
}
