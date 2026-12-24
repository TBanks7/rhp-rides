"use client";

/** Makes a private link and shows it once, ready to send. */
import { useState } from "react";
import { Button } from "./button";
import { buttonClasses } from "./button-styles";
import { useForm, type FormAction } from "./use-form";

type LinkFormProps = {
  action: FormAction;
  personId: string;
  firstName: string;
  label: string;
  isMain: boolean;
};

export function LinkForm({ action, personId, firstName, label, isMain }: LinkFormProps) {
  const { state, isPending, submit } = useForm(action);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

  if (state.link) {
    const { url, whatsappHref } = state.link;
    return (
      <div className="grid gap-3">
        <h3 className="font-medium">{firstName}’s private link</h3>
        <p className="text-ink-soft">
          Send it now. We don’t keep a copy, so it won’t be shown again. Send it only to{" "}
          {firstName}.
        </p>
        <p className="rounded-control border border-line-strong px-4 py-3 text-small">{url}</p>
        <a
          href={whatsappHref}
          target="_blank"
          rel="noreferrer"
          className={buttonClasses("main")}
        >
          Open WhatsApp
        </a>
        <Button
          look="second"
          onClick={() =>
            // Copying is only allowed on secure pages, so it can fail.
            Promise.resolve()
              .then(() => navigator.clipboard.writeText(url))
              .then(
                () => setCopied("yes"),
                () => setCopied("no"),
              )
          }
        >
          Copy the link
        </Button>
        <p role="status" className="text-center text-ink-soft">
          {copied === "yes" && "Copied"}
          {copied === "no" && "Copying didn’t work. Press and hold the link instead."}
        </p>
      </div>
    );
  }
  return (
    <form onSubmit={submit}>
      <input type="hidden" name="id" value={personId} />
      {state.confirm && (
        <>
          <input type="hidden" name="confirmed" value="yes" />
          <p role="alert" className="mb-4">
            {state.confirm}
          </p>
        </>
      )}
      <Button
        type="submit"
        look={state.confirm ? "danger" : isMain ? "main" : "second"}
        busy={isPending}
        busyLabel="One moment"
      >
        {state.confirm ? "Yes, make a new link" : label}
      </Button>
      <p role="status" className="mt-2 text-ink-soft">
        {isPending ? "" : state.message}
      </p>
    </form>
  );
}
