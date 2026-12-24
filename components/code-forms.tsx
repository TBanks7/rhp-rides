"use client";

/** Showing a six-digit code on one phone or app, and typing it into another. */
import { useState } from "react";
import { enterCode, showCode, type ShownCode } from "@/actions/notices";
import { Button } from "./button";
import { Field } from "./field";
import { useForm } from "./use-form";

export function ShowCode() {
  const [shown, setShown] = useState<ShownCode | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function show() {
    setIsBusy(true);
    setShown(
      await showCode().catch(() => ({
        message: "That didn’t work. Check your connection and try again.",
      })),
    );
    setIsBusy(false);
  }

  return (
    <>
      <div role="status">
        {shown && "code" in shown && (
          <p className="mb-8 rounded-card bg-surface p-5">
            <span className="block text-heading font-medium tracking-widest tabular-nums">
              {shown.code.slice(0, 3)} {shown.code.slice(3)}
            </span>
            <span className="mt-2 block text-ink-soft">
              Works once, for the next 10 minutes. Don’t send it to anyone.
            </span>
          </p>
        )}
        {shown && "message" in shown && <p className="mb-8">{shown.message}</p>}
      </div>
      <Button look={shown ? "second" : "main"} busy={isBusy} onClick={show}>
        {shown ? "Get a new code" : "Get a code"}
      </Button>
    </>
  );
}

export function EnterCode() {
  const { state, isPending, submit } = useForm(enterCode);
  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-6">
      <Field
        name="code"
        label="Code"
        hint="6 numbers, from the browser or phone that knows you"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        error={state.errors?.code}
      />
      {state.needsDigits && (
        <Field
          name="digits"
          label="Last four digits of your phone number"
          hint="This keeps riders’ addresses safe."
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          error={state.errors?.digits}
        />
      )}
      <Button type="submit" busy={isPending} busyLabel="Checking">
        Continue
      </Button>
      {state.message && !isPending && <p role="alert">{state.message}</p>}
    </form>
  );
}
