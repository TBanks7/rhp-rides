"use client";

/**
 * The ride request form, in short steps.
 *
 * Every step stays on the page and the others are only hidden, so nothing
 * typed is lost when someone goes back. Answers are never kept in the browser's
 * storage, because families share phones. The step number is in the address, so
 * the phone's own Back button goes back one step.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatTime } from "@/lib/dates";
import type { RideAnswers } from "@/lib/rider";
import {
  consentSchema,
  parseForm,
  personSchema,
  tripSchema,
  whereSchema,
  type FieldErrors,
} from "@/lib/validation";
import { Button } from "./button";
import { buttonClasses } from "./button-styles";
import { Checkbox } from "./checkbox";
import { ChoiceGroup } from "./choice";
import { Field } from "./field";
import { SeatPicker } from "./seat-picker";
import { Select } from "./select";
import { useForm, type FormAction } from "./use-form";

type Step = "person" | "where" | "trip";

/** Which step each answer is on, so an error can be shown where it belongs. */
const STEP_OF: Record<string, Step> = {
  firstName: "person",
  lastName: "person",
  phone: "person",
  landmarkId: "where",
  address: "where",
  unit: "where",
};

type RequestFormProps = {
  action: FormAction;
  landmarks: { id: string; name: string }[];
  /** "Sunday, 10 January" */
  day: string;
  /** Empty once it is too late to be taken to church. */
  readyTimes: string[];
  answers?: Partial<RideAnswers>;
  /** Asks for a name and number first. */
  isNewPerson: boolean;
  /** Which promise to ask for, if any. */
  promise?: "consent" | "told";
  /** The coordinator is filling this in for someone else. */
  forSomeoneElse?: boolean;
  submitLabel: string;
  busyLabel: string;
  /** Hidden values to send along. */
  fields?: Record<string, string>;
};

export function RequestForm({
  action,
  landmarks,
  day,
  readyTimes,
  answers = {},
  isNewPerson,
  promise,
  forSomeoneElse = false,
  submitLabel,
  busyLabel,
  fields = {},
}: RequestFormProps) {
  const steps: Step[] = isNewPerson ? ["person", "where", "trip"] : ["where", "trip"];
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Someone could open a later step's address directly, or reload the page,
  // so never show a step beyond the ones they have finished.
  const [reached, setReached] = useState(0);
  const searchParams = useSearchParams();
  const asked = Number(searchParams.get("step") ?? 1) - 1;
  const index = Math.min(Math.max(Number.isInteger(asked) ? asked : 0, 0), reached);
  const step = steps[index] ?? "where";

  const [stepErrors, setStepErrors] = useState<FieldErrors | null>(null);
  const [direction, setDirection] = useState<string>(answers.direction ?? "");

  function goTo(next: number) {
    setReached((furthest) => Math.max(furthest, next));
    const address = new URLSearchParams(searchParams);
    address.set("step", String(next + 1));
    window.history.pushState(null, "", `?${address}`);
  }

  const { state, isPending, submit } = useForm(action, (result) => {
    setStepErrors(null);
    const [firstProblem] = Object.keys(result.errors ?? {});
    if (!firstProblem) return;
    const problemStep = steps.indexOf(STEP_OF[firstProblem] ?? "trip");
    if (problemStep >= 0 && problemStep !== index) goTo(problemStep);
  });
  const errors = stepErrors ?? state.errors ?? {};

  /** The same checks the server makes, for quick help. The server still decides. */
  function findProblems(which: Step): FieldErrors {
    const data = new FormData(form.current ?? undefined);
    if (which === "person") return parseForm(personSchema, data).errors ?? {};
    if (which === "where") return parseForm(whereSchema, data).errors ?? {};
    const problems = { ...parseForm(tripSchema, data).errors };
    if (data.get("direction") !== "from_church" && !data.get("readyFrom")) {
      problems.readyFrom = "Choose a time";
    }
    if (promise === "consent") {
      Object.assign(problems, parseForm(consentSchema, data).errors);
    }
    if (promise === "told" && !data.get("told")) {
      problems.told = "Tell them first, then tick this box";
    }
    return problems;
  }

  function checkStep(): boolean {
    const problems = findProblems(step);
    const isFine = Object.keys(problems).length === 0;
    setStepErrors(isFine ? {} : problems);
    return isFine;
  }

  // Arriving at a step starts at its heading, for eyes and screen readers.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  // A problem moves to the first field that needs fixing.
  useEffect(() => {
    form.current
      ?.querySelector<HTMLElement>(
        "input[aria-invalid=true], select[aria-invalid=true], [aria-invalid=true] input",
      )
      ?.focus();
  }, [stepErrors, state]);

  const canReachChurch = readyTimes.length > 0;

  const headings: Record<Step, string> = {
    person: forSomeoneElse ? "Who needs a ride?" : "About you",
    where: forSomeoneElse ? "Where are they?" : "Where should we pick you up?",
    trip: day,
  };

  return (
    <form
      ref={form}
      // Until the page is ready, a plain submit must not put answers in the address.
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!checkStep()) return;
        // The Enter key also lands here, and on early steps means "Continue".
        if (index < steps.length - 1) goTo(index + 1);
        else submit(event);
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      <p className="text-small text-ink-soft">
        Step {index + 1} of {steps.length}
      </p>
      <h2 ref={heading} tabIndex={-1} className="mt-1 text-title focus:outline-none">
        {headings[step]}
      </h2>

      {isNewPerson && (
        <div hidden={step !== "person"} className="mt-6">
          <Field
            name="firstName"
            label="First name"
            autoComplete={forSomeoneElse ? "off" : "given-name"}
            maxLength={50}
            error={errors.firstName}
          />
          <Field
            name="lastName"
            label="Last name"
            autoComplete={forSomeoneElse ? "off" : "family-name"}
            maxLength={50}
            error={errors.lastName}
            className="mt-6"
          />
          <Field
            name="phone"
            label="Mobile number"
            type="tel"
            autoComplete={forSomeoneElse ? "off" : "tel"}
            maxLength={30}
            error={errors.phone}
            className="mt-6"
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

      <div hidden={step !== "where"} className="mt-6">
        <ChoiceGroup
          name="landmarkId"
          label="Nearest place"
          options={[
            ...landmarks.map((landmark) => ({ value: landmark.id, label: landmark.name })),
            { value: "unsure", label: "I’m not sure" },
          ]}
          defaultValue={answers.landmarkId === null ? "unsure" : answers.landmarkId}
          error={errors.landmarkId}
        />
        <Field
          name="address"
          label="Street address"
          hint="Our approved drivers and the coordinator can see this."
          autoComplete={forSomeoneElse ? "off" : "address-line1"}
          maxLength={150}
          defaultValue={answers.address}
          error={errors.address}
          className="mt-6"
        />
        <Field
          name="unit"
          label="Unit or buzzer"
          optional
          autoComplete={forSomeoneElse ? "off" : "address-line2"}
          maxLength={30}
          defaultValue={answers.unit}
          error={errors.unit}
          className="mt-6"
        />
      </div>

      <div hidden={step !== "trip"} className="mt-6">
        <SeatPicker
          name="headcount"
          label={forSomeoneElse ? "How many people?" : "How many people, including you?"}
          counting="people"
          max={8}
          defaultValue={answers.headcount}
        />
        <div
          onChange={(event) => {
            if (event.target instanceof HTMLInputElement) setDirection(event.target.value);
          }}
        >
          <ChoiceGroup
            name="direction"
            label="Which way?"
            options={[
              ...(canReachChurch
                ? [
                    { value: "both", label: "Both ways" },
                    { value: "to_church", label: "To church only" },
                  ]
                : []),
              { value: "from_church", label: "Home only", detail: "After the service" },
            ]}
            defaultValue={canReachChurch ? answers.direction : undefined}
            error={errors.direction}
            className="mt-8"
          />
        </div>
        {/* A ride home leaves after the service, so there is no time to choose. */}
        {direction !== "from_church" && canReachChurch && (
          <Select
            name="readyFrom"
            label="Ready from"
            placeholder="Choose a time"
            options={readyTimes.map((time) => ({ value: time, label: formatTime(time) }))}
            defaultValue={readyTimes.includes(answers.readyFrom ?? "") ? answers.readyFrom : ""}
            error={errors.readyFrom}
            className="mt-8"
          />
        )}
        <ChoiceGroup
          name="adultTravelling"
          label="Is an adult (18 or over) travelling?"
          options={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
          defaultValue={
            answers.adultTravelling === undefined
              ? undefined
              : answers.adultTravelling
                ? "yes"
                : "no"
          }
          error={errors.adultTravelling}
          className="mt-8"
        />
        <ChoiceGroup
          name="carSeat"
          label="Child car seat"
          options={[
            { value: "none", label: "No" },
            {
              value: "bringing",
              label: forSomeoneElse ? "Yes, they’ll bring it" : "Yes, I’ll bring it",
            },
            {
              value: "needed",
              label: forSomeoneElse ? "Yes, they need one" : "Yes, I need one",
            },
          ]}
          defaultValue={answers.carSeat ?? "none"}
          error={errors.carSeat}
          className="mt-8"
        />
        <Field
          name="note"
          label="Note for the driver"
          optional
          autoComplete="off"
          maxLength={200}
          defaultValue={answers.note}
          error={errors.note}
          className="mt-8"
        />
        {promise === "consent" && (
          <Checkbox name="consent" required error={errors.consent} className="mt-6">
            I agree to how my information is used.{" "}
            <Link href="/privacy" target="_blank" className="underline underline-offset-4">
              Read the privacy page
            </Link>
          </Checkbox>
        )}
        {promise === "told" && (
          <Checkbox name="told" required error={errors.told} className="mt-6">
            I told them that approved drivers will see their address.
          </Checkbox>
        )}
      </div>

      {state.message && !stepErrors && (
        <div role="alert" className="mt-6 border-t border-line pt-5">
          <p>{state.message}</p>
          {state.contactHref && (
            <a
              href={state.contactHref}
              target="_blank"
              rel="noreferrer"
              className={`${buttonClasses("second")} mt-4`}
            >
              WhatsApp the coordinator
            </a>
          )}
          {state.goTo && (
            <Link href={state.goTo.href} className={`${buttonClasses("second")} mt-4`}>
              {state.goTo.label}
            </Link>
          )}
        </div>
      )}

      <Button type="submit" busy={isPending} busyLabel={busyLabel} className="mt-8">
        {index < steps.length - 1 ? "Continue" : submitLabel}
      </Button>
      {index > 0 && (
        <Button look="text" className="mt-2" onClick={() => window.history.back()}>
          Back
        </Button>
      )}
    </form>
  );
}
