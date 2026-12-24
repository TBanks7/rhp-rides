"use client";

/**
 * Offers notifications, right after something useful. The browser's own
 * question opens only after "Turn on", because a "no" there is hard to undo.
 */
import { useState } from "react";
import { askAboutNoticesLater } from "@/actions/notices";
import { Button } from "./button";
import { Card } from "./card";
import { IphoneGuide } from "./iphone-guide";
import { Status } from "./status";
import { SubmitButton } from "./submit-button";
import { useNotices } from "./use-notices";

type AskNoticesProps = {
  question: string;
  detail: string;
  /** False for four weeks after "Not now". */
  mayAsk: boolean;
  className?: string;
};

export function AskNotices({ question, detail, mayAsk, className }: AskNoticesProps) {
  // Runs even when nothing is shown, to keep notifications working.
  const { state, isBusy, hasFailed, turnOn } = useNotices("person");
  const [hasTapped, setHasTapped] = useState(false);

  if (hasTapped && state === "on") {
    return (
      <Card className={className}>
        <Status kind="confirmed">Notifications are on. Change this under My details.</Status>
      </Card>
    );
  }
  if (!mayAsk || (state !== "off" && state !== "needs-home-screen")) return null;
  return (
    <Card title={question} className={className}>
      <p className="text-ink-soft">{detail}</p>
      <div className="mt-5 grid gap-2">
        {state === "off" ? (
          <Button
            look="second"
            busy={isBusy}
            busyLabel="Turning on"
            onClick={() => {
              setHasTapped(true);
              void turnOn();
            }}
          >
            Turn on
          </Button>
        ) : hasTapped ? (
          <IphoneGuide who="person" />
        ) : (
          <Button look="second" onClick={() => setHasTapped(true)}>
            Show me how
          </Button>
        )}
        {hasFailed && (
          <p role="alert">That didn’t work. Check your connection and try again.</p>
        )}
        <form action={askAboutNoticesLater}>
          <SubmitButton look="text" busyLabel="Saving">
            Not now
          </SubmitButton>
        </form>
      </div>
    </Card>
  );
}
