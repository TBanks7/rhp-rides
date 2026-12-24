/**
 * What a driver sees about a ride they have not taken. It can only show what
 * OpenRide holds, which never includes a name, phone or note (SPEC.md 11.1).
 */
import { formatTime } from "@/lib/dates";
import type { OpenRide } from "@/lib/drivers";
import { peopleText, waysText } from "@/lib/wording";

export const rideTitle = (ride: OpenRide) =>
  `${peopleText(ride.headcount)}${ride.landmarkName ? ` near ${ride.landmarkName}` : ""}`;

export function RideFacts({ ride }: { ride: OpenRide }) {
  return (
    <>
      <p>{ride.address}</p>
      <p className="mt-1 text-ink-soft">
        {waysText(ride.directions)}
        {ride.readyFrom && `, ready from ${formatTime(ride.readyFrom)}`}
      </p>
      <CarSeat need={ride.carSeat} />
      {!ride.adultTravelling && <p className="text-ink-soft">No adult is travelling</p>}
      {ride.isFirstRide && <p className="text-ink-soft">First ride with us</p>}
    </>
  );
}

export function CarSeat({ need }: { need: OpenRide["carSeat"] }) {
  if (need === "none") return null;
  return (
    <p className="text-ink-soft">
      {need === "needed" ? "Needs a child car seat from you" : "Bringing a child car seat"}
    </p>
  );
}
