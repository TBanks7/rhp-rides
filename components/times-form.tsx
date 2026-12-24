"use client";

/** Service, pickup and cutoff times: for one Sunday, or the usual ones. */
import { useState } from "react";
import type { DefaultTimes } from "@/lib/validation";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Field } from "./field";
import { useForm, type FormAction } from "./use-form";

type TimesFormProps = {
  action: FormAction;
  times: DefaultTimes;
  /** Left out for the usual times. */
  sunday?: { id: string; notice: string | null; isCancelled: boolean };
};

const TIMES: [name: keyof DefaultTimes, label: string][] = [
  ["serviceTime", "Service starts"],
  ["pickupStart", "Pickup from"],
  ["pickupEnd", "Pickup until"],
  ["cutoffTime", "Saturday cutoff"],
];

export function TimesForm({ action, times, sunday }: TimesFormProps) {
  // The coordinator confirms exactly what they were warned about. Editing
  // anything afterwards brings the warning back.
  const [hasEdited, setHasEdited] = useState(false);
  const { state, isPending, submit } = useForm(action, () => setHasEdited(false));
  const errors = state.errors ?? {};
  const warning = hasEdited ? undefined : state.confirm;
  // Several of these forms share a page, so each needs its own IDs.
  const id = (name: string) => `${sunday?.id ?? "usual"}-${name}`;

  return (
    <form method="post" noValidate onSubmit={submit} onChange={() => setHasEdited(true)}>
      {sunday && <input type="hidden" name="id" value={sunday.id} />}
      {warning && <input type="hidden" name="confirmed" value="yes" />}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-4">
        {TIMES.map(([name, label]) => (
          <Field
            key={name}
            name={name}
            id={id(name)}
            label={label}
            type="time"
            defaultValue={times[name]}
            error={errors[name]}
          />
        ))}
      </div>
      {sunday && (
        <>
          <Field
            name="notice"
            id={id("notice")}
            label="Notice for everyone"
            hint="Shown on the home page. Leave out names and addresses."
            optional
            autoComplete="off"
            maxLength={200}
            defaultValue={sunday.notice ?? ""}
            error={errors.notice}
            className="mt-6"
          />
          <Checkbox
            name="isCancelled"
            id={id("isCancelled")}
            defaultChecked={sunday.isCancelled}
            className="mt-4"
          >
            No rides this Sunday
          </Checkbox>
        </>
      )}
      {warning && (
        <p role="alert" className="mt-4 border-t border-line pt-4">
          {warning}
        </p>
      )}
      <Button
        type="submit"
        look={warning ? "danger" : "second"}
        busy={isPending}
        busyLabel="Saving"
        className="mt-4"
      >
        {warning ? "Save anyway" : "Save"}
      </Button>
      <p role="status" className="mt-2 text-center text-ink-soft">
        {isPending || hasEdited ? "" : (state.message ?? (state.saved ? "Saved" : ""))}
      </p>
    </form>
  );
}
