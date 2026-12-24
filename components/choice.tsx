/**
 * Picks one thing from a short list. One panel with hairlines between the rows,
 * rather than a box around each option.
 *
 * These are real radio buttons underneath, so arrow keys, screen readers and
 * forms all work without extra code.
 */
import type { ReactNode } from "react";
import { describedBy, ErrorMessage } from "./field";

export type ChoiceOption = { value: string; label: string; detail?: string };

type ChoiceGroupProps = {
  name: string;
  label: string;
  options: ChoiceOption[];
  defaultValue?: string;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
};

export function ChoiceGroup({
  name,
  label,
  options,
  defaultValue,
  hint,
  error,
  className = "",
}: ChoiceGroupProps) {
  return (
    <fieldset
      role="radiogroup"
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(name, hint, error)}
      className={`min-w-0 ${className}`}
    >
      <legend className="text-small font-medium">{label}</legend>
      {hint && (
        <p id={`${name}-hint`} className="mt-0.5 text-small text-ink-soft">
          {hint}
        </p>
      )}
      <div className="mt-2 divide-y divide-line rounded-card bg-surface px-4">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-14 cursor-pointer items-center gap-3 py-3 has-checked:font-medium has-focus-visible:rounded-control has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
          >
            <span className="min-w-0 flex-1">
              {option.label}
              {option.detail && (
                <span className="block text-small font-normal text-ink-soft">
                  {option.detail}
                </span>
              )}
            </span>
            <input
              type="radio"
              name={name}
              value={option.value}
              defaultChecked={option.value === defaultValue}
              required
              // The ring is drawn around the whole row instead.
              className="size-5 shrink-0 accent-primary focus-visible:outline-none"
            />
          </label>
        ))}
      </div>
      {error && <ErrorMessage id={`${name}-error`}>{error}</ErrorMessage>}
    </fieldset>
  );
}
