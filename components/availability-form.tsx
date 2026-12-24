"use client";

/**
 * "Can you drive this Sunday?" Offering less than before may leave rides
 * without a seat, so then it asks which ones to give back.
 */
import type { DriverAnswers } from "@/lib/drivers";
import { waysInSentence } from "@/lib/wording";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { ChoiceGroup } from "./choice";
import { SeatPicker } from "./seat-picker";
import { Select } from "./select";
import { useForm, type FormAction } from "./use-form";

type AvailabilityFormProps = {
  action: FormAction;
  answers: DriverAnswers;
  landmarks: { id: string; name: string }[];
  submitLabel: string;
  /** The coordinator is answering for a driver who phoned. */
  forSomeoneElse?: boolean;
  fields?: Record<string, string>;
};

export function AvailabilityForm({
  action,
  answers,
  landmarks,
  submitLabel,
  forSomeoneElse = false,
  fields = {},
}: AvailabilityFormProps) {
  const { state, isPending, submit } = useForm(action);
  const errors = state.errors ?? {};
  const they = forSomeoneElse ? "they" : "you";
  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-8">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SeatPicker
        name="seats"
        label={`How many empty seats do ${they} have?`}
        counting="empty seats"
        max={7}
        defaultValue={answers.seats}
      />
      <Select
        name="landmarkId"
        id="drives-from"
        label="Driving from"
        placeholder="Choose the nearest place"
        options={landmarks.map(({ id, name }) => ({ value: id, label: name }))}
        defaultValue={answers.landmarkId}
        error={errors.landmarkId}
      />
      <ChoiceGroup
        name="direction"
        label={`Which way can ${they} drive?`}
        options={[
          { value: "both", label: "Both ways" },
          { value: "to_church", label: "To church only" },
          { value: "from_church", label: "Home only", detail: "After the service" },
        ]}
        defaultValue={answers.direction}
        error={errors.direction}
      />
      <Checkbox name="twoTrips" defaultChecked={answers.twoTrips}>
        Could {they} do two trips?
        <span className="block text-small text-ink-soft">
          If there is time to go back for more people.
        </span>
      </Checkbox>

      {state.cancelRide && state.cancelRide.length > 0 && (
        <fieldset role="group" aria-describedby="cancel-ride-hint">
          <legend className="font-medium">
            {forSomeoneElse ? "They’ve" : "You’ve"} asked for a ride that way
          </legend>
          <p id="cancel-ride-hint" role="alert" className="mt-1 text-ink-soft">
            To drive instead, tick to cancel it, then save again. Or choose the other way.
          </p>
          {state.cancelRide.map((direction) => (
            <Checkbox
              key={direction}
              id={`cancel-${direction}`}
              name="cancelRide"
              value={direction}
            >
              Cancel {forSomeoneElse ? "their" : "my"} ride {waysInSentence([direction])}
            </Checkbox>
          ))}
        </fieldset>
      )}
      {state.release && (
        <fieldset role="group" aria-describedby="release-hint">
          <legend className="font-medium">These rides no longer fit</legend>
          <p id="release-hint" role="alert" className="mt-1 text-ink-soft">
            Tick the ones to give back, then save again. Or offer more seats.
          </p>
          <div className="mt-2 divide-y divide-line rounded-card bg-surface px-4">
            {state.release.map((ride) => (
              <label
                key={ride.id}
                className="flex min-h-14 cursor-pointer items-center gap-3 py-3"
              >
                <span className="min-w-0 flex-1">{ride.label}</span>
                <input
                  type="checkbox"
                  name="release"
                  value={ride.id}
                  // A ride has to go when that direction or trip is gone.
                  defaultChecked={ride.must}
                  className="size-5 shrink-0 accent-primary"
                />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <Button type="submit" busy={isPending} busyLabel="Saving">
          {submitLabel}
        </Button>
        <p role="status" className="mt-2 text-center text-ink-soft">
          {isPending ? "" : (state.message ?? (state.saved ? "Saved" : ""))}
        </p>
      </div>
    </form>
  );
}
