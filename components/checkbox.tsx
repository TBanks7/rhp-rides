/** One box to tick, with the whole line tappable. */
import type { ReactNode } from "react";
import { describedBy, ErrorMessage } from "./field";

type CheckboxProps = {
  name: string;
  /** Needed when the page has several forms. */
  id?: string;
  /** Sent when ticked, for a list of boxes that share a name. */
  value?: string;
  children: ReactNode;
  error?: ReactNode;
  required?: boolean;
  defaultChecked?: boolean;
  className?: string;
};

export function Checkbox({
  name,
  id = name,
  value,
  children,
  error,
  required,
  defaultChecked,
  className = "",
}: CheckboxProps) {
  return (
    <div className={className}>
      <label className="flex min-h-12 cursor-pointer items-start gap-3 py-3">
        <input
          type="checkbox"
          id={id}
          name={name}
          value={value}
          required={required}
          defaultChecked={defaultChecked}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, undefined, error)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        <span className="min-w-0">{children}</span>
      </label>
      {error && <ErrorMessage id={`${id}-error`}>{error}</ErrorMessage>}
    </div>
  );
}
