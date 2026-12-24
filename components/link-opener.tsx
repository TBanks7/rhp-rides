"use client";

/**
 * Reads a private link. The secret is taken out of the address bar at once and
 * kept only in memory, and nothing happens until the person taps Continue.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { LinkPreview } from "@/lib/links";
import { Button } from "./button";
import { buttonClasses } from "./button-styles";
import { Field } from "./field";
import { useForm, type FormAction } from "./use-form";

type LinkOpenerProps = {
  check: (token: string) => Promise<LinkPreview | { status: "wait" }>;
  action: FormAction;
};

type Found = LinkPreview | { status: "wait" | "offline" | "forgotten" };

export function LinkOpener({ check, action }: LinkOpenerProps) {
  const [token, setToken] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const { state, isPending, submit } = useForm(action);
  const hasRead = useRef(false);

  useEffect(() => {
    function read() {
      const secret = window.location.hash.slice(1);
      // React runs this twice in development, the second time with no secret left.
      if (!secret && hasRead.current) return;
      hasRead.current = true;
      window.history.replaceState(null, "", "/go");
      setToken(secret);
      if (!secret) return setFound({ status: "forgotten" });
      setFound(null);
      check(secret).then(setFound, () => setFound({ status: "offline" }));
    }
    read();
    // Tapping another link while this page is open only changes the hash.
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [check]);

  if (!found) {
    return (
      <>
        <h1 className="text-heading">Opening your link</h1>
        <p role="status" className="mt-2 text-ink-soft">
          One moment.
        </p>
      </>
    );
  }
  if (found.status !== "ok") {
    return (
      <>
        <h1 className="text-heading">{HEADINGS[found.status]}</h1>
        <p role="alert" className="mt-2 text-ink-soft">
          {PROBLEMS[found.status]}
        </p>
        <Link href="/" className={`${buttonClasses("second")} mt-8`}>
          Go to the home page
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-heading">Hi {found.firstName}</h1>
      <p className="mt-2 text-ink-soft">
        This phone will remember you. If you’re not {found.firstName}, close this page.
      </p>
      <form method="post" noValidate onSubmit={submit} className="mt-8 grid gap-6">
        <input type="hidden" name="token" value={token} />
        {found.needsDigits && (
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
        <Button type="submit" busy={isPending} busyLabel="One moment">
          Continue as {found.firstName}
        </Button>
      </form>
      {state.message && !isPending && (
        <p role="alert" className="mt-4">
          {state.message}
        </p>
      )}
    </>
  );
}

const HEADINGS = {
  bad: "This link doesn’t work",
  wait: "Please try again",
  offline: "Please try again",
  forgotten: "Open your link again",
};

const PROBLEMS = {
  bad: "It may be old, or only part of it was copied. Tap the whole link in WhatsApp, or ask the coordinator for a new one.",
  wait: "Too many links were opened from here. Wait an hour, then tap your link again.",
  offline: "The connection dropped. Tap your link again.",
  forgotten:
    "To keep it private, this page forgets your link when you refresh it. Tap the whole link in WhatsApp again.",
};
