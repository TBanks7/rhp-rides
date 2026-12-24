"use client";

/** Changes a name and phone number. The coordinator can change the landmark too. */
import type { PersonInput } from "@/lib/validation";
import { Button } from "./button";
import { Field } from "./field";
import { Select } from "./select";
import { useForm, type FormAction } from "./use-form";

type DetailsFormProps = {
  action: FormAction;
  person: PersonInput;
  landmark?: { label: string; value: string; options: { value: string; label: string }[] };
  fields?: Record<string, string>;
};

export function DetailsForm({ action, person, landmark, fields = {} }: DetailsFormProps) {
  const { state, isPending, submit } = useForm(action);
  const errors = state.errors ?? {};
  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-6">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Field
        name="firstName"
        label="First name"
        autoComplete="given-name"
        maxLength={50}
        defaultValue={person.firstName}
        error={errors.firstName}
      />
      <Field
        name="lastName"
        label="Last name"
        autoComplete="family-name"
        maxLength={50}
        defaultValue={person.lastName}
        error={errors.lastName}
      />
      <Field
        name="phone"
        label="Mobile number"
        type="tel"
        autoComplete="tel"
        maxLength={30}
        defaultValue={person.phone}
        error={errors.phone}
      />
      {landmark && (
        <Select
          name="landmarkId"
          id="landmark"
          label={landmark.label}
          options={landmark.options}
          defaultValue={landmark.value}
          error={errors.landmarkId}
        />
      )}
      <Button
        type="submit"
        look={landmark ? "second" : "main"}
        busy={isPending}
        busyLabel="Saving"
      >
        {landmark ? "Save details" : "Save my details"}
      </Button>
      <p role="status" className="text-center text-ink-soft">
        {isPending ? "" : (state.message ?? (state.saved ? "Saved" : ""))}
      </p>
    </form>
  );
}
