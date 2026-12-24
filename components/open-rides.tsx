"use client";

/** "Rides you could take", nearest first, with one message for the whole list. */
import Link from "next/link";
import { useRef } from "react";
import type { ListedRide } from "@/lib/drivers";
import { DISTANCE_NAMES } from "@/lib/wording";
import { Button } from "./button";
import { buttonClasses } from "./button-styles";
import { Card } from "./card";
import { RideFacts, rideTitle } from "./ride-facts";
import { Select } from "./select";
import { useForm, type FormAction } from "./use-form";

type OpenRidesProps = {
  rides: ListedRide[];
  action: FormAction;
  /** False until the driver has said yes, so taking a ride asks for seats first. */
  isDriving: boolean;
};

const WAYS = [
  { value: "both", label: "Both ways" },
  { value: "to_church", label: "To church only" },
  { value: "from_church", label: "Ride home only" },
];

export function OpenRides({ rides, action, isDriving }: OpenRidesProps) {
  const message = useRef<HTMLParagraphElement>(null);
  // The card that was tapped disappears, so the answer goes above the list
  // and the page moves to it.
  const { state, isPending, submit } = useForm(action, () =>
    requestAnimationFrame(() => {
      message.current?.focus({ preventScroll: true });
      message.current?.scrollIntoView({ block: "center" });
    }),
  );
  const text = state.saved
    ? "It’s yours. You’ll find their name and number under “Your rides”."
    : state.message;

  return (
    <>
      <p ref={message} tabIndex={-1} role="status" className="focus:outline-none">
        {text && <span className="mt-3 block border-y border-line py-4">{text}</span>}
      </p>
      {rides.length === 0 && (
        <p className="mt-2 text-ink-soft">
          No open rides near you right now. Thanks for being available. Check back on Saturday
          evening.
        </p>
      )}
      <ul className="mt-4 grid gap-4">
        {rides.map((ride) => (
          // The ID lets the seats form come back to this ride.
          <li key={ride.requestId} id={`ride-${ride.requestId}`} className="scroll-mt-4">
            <Card title={rideTitle(ride)} headingLevel={3}>
              <RideFacts ride={ride} />
              {ride.distance !== "elsewhere" && (
                <p className="text-ink-soft">{DISTANCE_NAMES[ride.distance]}</p>
              )}
              {!isDriving ? (
                <Link
                  href={`/drive?answer=1&ride=${ride.requestId}`}
                  className={`${buttonClasses("second")} mt-5`}
                >
                  Take this ride
                </Link>
              ) : ride.reason ? (
                <>
                  <p className="mt-3">{ride.reason}</p>
                  <Button look="second" disabled className="mt-4">
                    Take this ride
                  </Button>
                </>
              ) : (
                <form onSubmit={submit} className="mt-5 grid gap-4">
                  <input type="hidden" name="id" value={ride.requestId} />
                  {ride.fits.length === 2 ? (
                    <Select
                      name="direction"
                      id={`way-${ride.requestId}`}
                      label="Which way can you take them?"
                      options={WAYS}
                      defaultValue="both"
                    />
                  ) : (
                    <>
                      <input type="hidden" name="direction" value={ride.fits[0]} />
                      {ride.directions.length === 2 && (
                        <p>
                          You have room{" "}
                          {ride.fits[0] === "to_church" ? "to church" : "for the ride home"}{" "}
                          only.
                        </p>
                      )}
                    </>
                  )}
                  <Button type="submit" look="second" busy={isPending} busyLabel="One moment">
                    Take this ride
                  </Button>
                </form>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
