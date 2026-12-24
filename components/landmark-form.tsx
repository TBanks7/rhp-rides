"use client";

/** Adds a landmark, or changes one. */
import { Button } from "./button";
import { Field } from "./field";
import { Select } from "./select";
import { useForm, type FormAction } from "./use-form";

const ZONES = [
  { value: "north", label: "North" },
  { value: "south", label: "South" },
  { value: "east", label: "East" },
  { value: "west", label: "West" },
  { value: "downtown", label: "Downtown" },
];

type LandmarkFormProps = {
  action: FormAction;
  landmark?: { id: string; name: string; zone: string };
};

export function LandmarkForm({ action, landmark }: LandmarkFormProps) {
  const { state, isPending, submit } = useForm(action);
  const errors = state.errors ?? {};
  const id = (name: string) => `${landmark?.id ?? "new"}-${name}`;
  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-4">
      {landmark && <input type="hidden" name="id" value={landmark.id} />}
      <Field
        name="name"
        id={id("name")}
        label="Name"
        autoComplete="off"
        maxLength={60}
        defaultValue={landmark?.name}
        error={errors.name}
      />
      <Select
        name="zone"
        id={id("zone")}
        label="Part of town"
        placeholder={landmark ? undefined : "Choose one"}
        options={ZONES}
        defaultValue={landmark?.zone ?? ""}
        error={errors.zone}
      />
      <Button type="submit" look="second" busy={isPending} busyLabel="Saving">
        {landmark ? "Save" : "Add landmark"}
      </Button>
      <p role="status" className="text-center text-ink-soft">
        {isPending ? "" : (state.message ?? (state.saved ? "Saved" : ""))}
      </p>
    </form>
  );
}
