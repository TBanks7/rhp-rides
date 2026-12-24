/** One ride in a driver's own car, with everything they need to do it. */
import { giveRideBack, moveAlong, switchTrip } from "@/actions/driver";
import { formatTime, torontoTime } from "@/lib/dates";
import type { DriverRide } from "@/lib/drivers";
import type { ProgressStep } from "@/lib/matching";
import { messages, whatsappLink } from "@/lib/messages";
import { formatPhone } from "@/lib/validation";
import { peopleText } from "@/lib/wording";
import { buttonClasses, type ButtonLook } from "./button-styles";
import { Card } from "./card";
import { ConfirmButton } from "./confirm-button";
import { MapsLink } from "./maps-link";
import { CarSeat } from "./ride-facts";
import { Status } from "./status";
import { SubmitButton } from "./submit-button";

type DriverRideProps = {
  ride: DriverRide;
  driverName: string;
  /** Progress buttons only make sense on the Sunday itself. */
  isToday: boolean;
  /** The one ride whose next step stands out. */
  isNext: boolean;
};

export function DriverRideCard({ ride, driverName, isToday, isNext }: DriverRideProps) {
  const isHome = ride.direction === "from_church";
  const text = isHome
    ? messages.rideHome(ride.firstName, driverName)
    : ride.isOnMyWay
      ? messages.onMyWay(ride.firstName)
      : messages.introduction(ride.firstName, driverName, formatTime(ride.readyFrom ?? ""));
  const look = isNext ? "main" : "second";

  return (
    <Card title={ride.name} headingLevel={4}>
      <p>
        {peopleText(ride.headcount)}
        {!isHome && ride.readyFrom && `, ready from ${formatTime(ride.readyFrom)}`}
      </p>
      <p>{ride.address}</p>
      <p className="text-ink-soft">{formatPhone(ride.phone)}</p>
      <CarSeat need={ride.carSeat} />
      {!ride.adultTravelling && <p className="text-ink-soft">No adult is travelling</p>}
      {ride.note && <p className="mt-2 border-l border-line-strong pl-3">{ride.note}</p>}
      {(ride.updatedAt || ride.isReady || ride.status !== "confirmed") && (
        <div className="mt-3 grid gap-1">
          {ride.updatedAt && ride.status === "confirmed" && (
            <Status kind="waiting">
              Updated at {formatTime(torontoTime(ride.updatedAt))}. Please check the details.
            </Status>
          )}
          {ride.isReady && ride.status === "confirmed" && (
            <Status kind="confirmed">Ready</Status>
          )}
          {ride.status === "picked_up" && <Status kind="moving">In your car</Status>}
          {ride.status === "completed" && <Status kind="confirmed">Dropped off</Status>}
        </div>
      )}

      {ride.status !== "completed" && (
        <div className="mt-5 grid grid-cols-2 gap-3 *:last:odd:col-span-2">
          <a href={`tel:${ride.phone}`} className={buttonClasses("second")}>
            Call
          </a>
          <a
            href={whatsappLink(ride.phone, text)}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses("second")}
          >
            WhatsApp
          </a>
          <MapsLink address={ride.street} />
        </div>
      )}

      {isToday && (
        <div className="mt-3 grid gap-2">
          {ride.status === "confirmed" && (
            <>
              {!isHome && !ride.isOnMyWay && (
                <Step ride={ride} step="on-my-way" look={look} label="On my way" />
              )}
              <Step
                ride={ride}
                step="picked-up"
                look={isHome || ride.isOnMyWay ? look : "second"}
                label="Picked up"
              />
              {ride.isOnMyWay && (
                <Step ride={ride} step="undo" look="text" label="Undo “On my way”" />
              )}
            </>
          )}
          {ride.status === "picked_up" && (
            <>
              <Step ride={ride} step="dropped-off" look={look} label="Dropped off" />
              <Step ride={ride} step="undo" look="text" label="Undo “Picked up”" />
            </>
          )}
          {ride.status === "completed" && (
            <Step ride={ride} step="undo" look="text" label="Undo “Dropped off”" />
          )}
        </div>
      )}

      {ride.status === "confirmed" && (
        <div className="mt-2 grid">
          {ride.hasOtherTrip && (
            <form action={switchTrip}>
              <input type="hidden" name="id" value={ride.legId} />
              <SubmitButton look="text" busyLabel="Moving">
                Move to trip {ride.trip === 1 ? 2 : 1}
              </SubmitButton>
            </form>
          )}
          <ConfirmButton
            label="I can’t take this one"
            look="text"
            title={`Give back ${ride.firstName}’s ride?`}
            confirmLabel="Yes, give it back"
            busyLabel="Giving it back"
            keepLabel="Keep this ride"
            action={giveRideBack}
            fields={{ id: ride.requestId, direction: ride.direction }}
          >
            {isHome ? "Only the ride home. " : "Only the ride to church. "}
            We’ll look for another driver and the coordinator will see it. You don’t need to say
            why.
          </ConfirmButton>
        </div>
      )}
    </Card>
  );
}

type StepProps = { ride: DriverRide; step: ProgressStep; look: ButtonLook; label: string };

function Step({ ride, step, look, label }: StepProps) {
  return (
    <form action={moveAlong}>
      <input type="hidden" name="id" value={ride.legId} />
      <input type="hidden" name="step" value={step} />
      <SubmitButton look={look} busyLabel="Saving">
        {label}
      </SubmitButton>
    </form>
  );
}
