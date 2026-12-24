/** Short phrases used on more than one screen. Safe in browser code. */
import { formatTime } from "./dates";
import type { Direction, DirectionChoice, Distance, LegStatus } from "./rides";

export const DIRECTION_NAMES: Record<Direction, string> = {
  to_church: "To church",
  from_church: "Ride home",
};

export const CHOICE_NAMES: Record<DirectionChoice, string> = {
  both: "both ways",
  to_church: "to church only",
  from_church: "home only",
};

/** For drivers looking at a ride. */
export const waysText = (directions: Direction[]) =>
  directions.length === 2 ? "Both ways" : DIRECTION_NAMES[directions[0] ?? "to_church"];

/** "to church", as part of a sentence. */
export const waysInSentence = (directions: Direction[]) =>
  directions.length === 2
    ? "both ways"
    : directions[0] === "from_church"
      ? "home"
      : "to church";

export const DISTANCE_NAMES: Record<Distance, string> = {
  same: "Near where you start",
  near: "In your part of town",
  elsewhere: "Elsewhere",
};

/** For the coordinator, who needs plain facts rather than reassurance. */
export const STATUS_NAMES: Record<LegStatus, string> = {
  held: "Waiting for you",
  open: "Needs a driver",
  offered: "Waiting for a reply",
  confirmed: "Confirmed",
  picked_up: "On the way",
  completed: "Done",
  cancelled: "Cancelled",
};

export const peopleText = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

export const fullName = (person: { firstName: string | null; lastName: string | null }) =>
  [person.firstName, person.lastName].filter(Boolean).join(" ") || "Deleted person";

/** "Ada, Joy and Peter" */
export const listText = (names: string[]) =>
  new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names);

/** "2 people, adult travelling, near Trent University, both ways, ready from 9:15 AM". */
export function rideSummary(ride: {
  headcount: number;
  adultTravelling: boolean;
  landmarkName: string | null;
  direction: DirectionChoice;
  readyFrom: string | null;
}): string {
  return [
    peopleText(ride.headcount),
    // Shown because "same as usual" repeats this answer too (18.6).
    ride.adultTravelling ? "adult travelling" : "no adult travelling",
    ride.landmarkName && `near ${ride.landmarkName}`,
    CHOICE_NAMES[ride.direction],
    ride.readyFrom && `ready from ${formatTime(ride.readyFrom)}`,
  ]
    .filter(Boolean)
    .join(", ");
}
