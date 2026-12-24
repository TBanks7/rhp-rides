/** A drop-down for a longer list of short choices, such as times. Opens the phone's own picker. */
import { ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { describedBy, ErrorMessage } from "./field";

type SelectProps = Omit<ComponentProps<"select">, "name" | "children"> & {
  name: string;
  label: string;
  options: { value: string; label: string }[];
  /** Shown first, and does not count as an answer. */
  placeholder?: string;
  error?: ReactNode;
};

export function Select({
  name,
  id = name,
  label,
  options,
  placeholder,
  error,
  className = "",
  ...select
}: SelectProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-small font-medium">
        {label}
      </label>
      <div className="relative mt-2">
        <select
          {...select}
          id={id}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, undefined, error)}
          className="block min-h-13 w-full appearance-none rounded-control border border-line-strong bg-surface py-3 pr-11 pl-4 aria-invalid:border-danger"
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          strokeWidth={1.5}
          className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2"
        />
      </div>
      {error && <ErrorMessage id={`${id}-error`}>{error}</ErrorMessage>}
    </div>
  );
}
