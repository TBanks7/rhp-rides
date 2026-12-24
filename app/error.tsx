"use client";

/**
 * Shown when something unexpected breaks. The code matches one in the server
 * log, so a problem can be found without anyone reading out personal details.
 */
import { Button } from "@/components/button";

type ErrorPageProps = { error: Error & { digest?: string }; reset: () => void };

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  return (
    <div role="alert">
      <h1 className="text-heading">This page didn&rsquo;t load</h1>
      <p className="mt-2 text-ink-soft">
        Check your connection and try again. If it keeps happening, tell the coordinator
        {error.digest ? ` this code: ${error.digest}` : ""}.
      </p>
      <Button className="mt-8" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
