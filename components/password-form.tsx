"use client";

import { Button } from "./button";
import { Field } from "./field";
import { useForm, type FormAction } from "./use-form";

export function PasswordForm({ action }: { action: FormAction }) {
  const { state, isPending, submit } = useForm(action);
  return (
    <form method="post" noValidate onSubmit={submit}>
      <Field
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        maxLength={200}
        error={state.errors?.password ?? state.message}
      />
      <Button type="submit" busy={isPending} busyLabel="Signing in" className="mt-8">
        Sign in
      </Button>
    </form>
  );
}
