"use client";

/** The coordinator picks a driver for a ride: asks them, or records that they agreed. */
import type { Direction } from "@/lib/rides";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { ChoiceGroup } from "./choice";
import { useForm, type FormAction } from "./use-form";

type ChooseDriverProps = {
  action: FormAction;
  requestId: string;
  drivers: { id: string; name: string; detail: string }[];
  /** Directions that still need a driver. */
  waiting: Direction[];
};

export function ChooseDriver({ action, requestId, drivers, waiting }: ChooseDriverProps) {
  const { state, isPending, submit } = useForm(action);
  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <input type="hidden" name="requestId" value={requestId} />
      <ChoiceGroup
        name="driverId"
        label="Drivers with room, nearest first"
        options={drivers.map(({ id, name, detail }) => ({ value: id, label: name, detail }))}
        error={state.errors?.driverId}
      />
      {waiting.length === 2 ? (
        <ChoiceGroup
          name="direction"
          label="Which way?"
          options={[
            { value: "both", label: "Both ways" },
            { value: "to_church", label: "To church only" },
            { value: "from_church", label: "Home only" },
          ]}
          defaultValue="both"
        />
      ) : (
        <input type="hidden" name="direction" value={waiting[0]} />
      )}
      <Checkbox name="agreed">
        They already said yes
        <span className="block text-small text-ink-soft">
          Leave this empty to ask them in the app first.
        </span>
      </Checkbox>
      <div>
        <Button type="submit" look="second" busy={isPending} busyLabel="Saving">
          Give them this ride
        </Button>
        <p role="status" className="mt-2 text-ink-soft">
          {isPending ? "" : state.message}
        </p>
      </div>
    </form>
  );
}
