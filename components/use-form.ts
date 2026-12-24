"use client";

/**
 * Sends a form to a Server Action without ever losing what was typed.
 *
 * React normally empties a form after its action runs. Sending it ourselves
 * avoids that. If the connection drops, the person sees a message and can
 * simply try again, instead of an error page.
 */
import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, type FormEvent } from "react";
import type { FormState } from "@/lib/validation";

export type FormAction = (previous: FormState, form: FormData) => Promise<FormState>;

export function useForm(action: FormAction, onResult?: (state: FormState) => void) {
  const [state, send, isPending] = useActionState(
    async (previous: FormState, form: FormData): Promise<FormState> => {
      let next: FormState;
      try {
        next = await action(previous, form);
      } catch (error) {
        // Moving to another page also arrives here, and must carry on.
        unstable_rethrow(error);
        const code =
          error instanceof Error && "digest" in error ? ` (code ${String(error.digest)})` : "";
        next = {
          message: `That didn’t go through${code}. Check your connection and try again. Your answers are still here.`,
        };
      }
      onResult?.(next);
      return next;
    },
    {},
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => send(form));
  }
  return { state, isPending, submit };
}
