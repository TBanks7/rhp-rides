"use client";

/** Signs someone up to drive, on one short page. Asks for no documents (SPEC.md 6.4). */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Field } from "./field";
import { SeatPicker } from "./seat-picker";
import { Select } from "./select";
import { useForm, type FormAction } from "./use-form";

type DriverFormProps = {
  action: FormAction;
  landmarks: { id: string; name: string }[];
  /** Asks for a name and number too. */
  isNewPerson: boolean;
  needsConsent: boolean;
};

export function DriverForm({ action, landmarks, isNewPerson, needsConsent }: DriverFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const { state, isPending, submit } = useForm(action);
  const errors = state.errors ?? {};

  // A problem moves to the first field that needs fixing.
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [state]);

  return (
    <form ref={form} method="post" noValidate onSubmit={submit}>
      {isNewPerson && (
        <div className="mb-8 grid gap-6">
          <Field
            name="firstName"
            label="First name"
            autoComplete="given-name"
            maxLength={50}
            error={errors.firstName}
          />
          <Field
            name="lastName"
            label="Last name"
            autoComplete="family-name"
            maxLength={50}
            error={errors.lastName}
          />
          <Field
            name="phone"
            label="Mobile number"
            hint="Use your WhatsApp number. Your private link goes there."
            type="tel"
            autoComplete="tel"
            maxLength={30}
            error={errors.phone}
          />
          {/* A trap for programs that fill in every box. People never see or reach it. */}
          <div aria-hidden="true" className="absolute left-[-999rem]">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
        </div>
      )}
      <Select
        name="landmarkId"
        label="Where do you usually drive from?"
        placeholder="Choose the nearest place"
        options={landmarks.map(({ id, name }) => ({ value: id, label: name }))}
        error={errors.landmarkId}
      />
      <SeatPicker
        name="seats"
        label="How many empty seats do you usually have?"
        counting="empty seats"
        max={7}
        defaultValue={3}
        className="mt-8"
      />
      <div className="mt-6">
        <Checkbox name="licence" required error={errors.licence}>
          I hold a valid driver’s licence.
        </Checkbox>
        <Checkbox name="insured" required error={errors.insured}>
          My vehicle is insured.
        </Checkbox>
        <Checkbox name="private" required error={errors.private}>
          I’ll keep riders’ names, numbers and addresses private.
        </Checkbox>
        {needsConsent && (
          <Checkbox name="consent" required error={errors.consent}>
            I agree to how my information is used.{" "}
            <Link href="/privacy" target="_blank" className="underline underline-offset-4">
              Read the privacy page
            </Link>
          </Checkbox>
        )}
      </div>
      <Button type="submit" busy={isPending} busyLabel="Signing you up" className="mt-6">
        Sign up to drive
      </Button>
      <p role="status" className="mt-2 text-ink-soft">
        {isPending ? "" : state.message}
      </p>
    </form>
  );
}
