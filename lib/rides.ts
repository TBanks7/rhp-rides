/**
 * The ride rules from SPEC.md sections 7 and 18.
 *
 * Everything here is a plain function: facts in, answer out. No database and
 * no clock, so each rule is easy to read and test. lib/requests.ts and
 * lib/board.ts apply them.
 */
import { torontoDate, torontoMoment } from "./dates";
import type { direction, legStatus, usualDirection } from "./schema";

export type Direction = (typeof direction.enumValues)[number];
export type LegStatus = (typeof legStatus.enumValues)[number];
/** What a rider picks. "both" becomes two legs, matched separately. */
export type DirectionChoice = (typeof usualDirection.enumValues)[number];

export const DIRECTIONS: readonly Direction[] = ["to_church", "from_church"];

/**
 * Every allowed change of status. Anything missing is refused.
 *
 * Drivers can undo a mistaken "Picked up" or "Dropped off", so those go back one
 * step.
 *
 * "held" appears as a destination because a rider can say later that no adult
 * is travelling. The ride then goes back to the coordinator, even if a driver
 * had taken it (18.6).
 */
const MOVES: Record<LegStatus, readonly LegStatus[]> = {
  held: ["open", "offered", "cancelled"],
  open: ["confirmed", "offered", "held", "cancelled"],
  offered: ["confirmed", "open", "held", "cancelled"],
  confirmed: ["picked_up", "open", "held", "cancelled"],
  picked_up: ["completed", "confirmed"],
  completed: ["picked_up"],
  cancelled: [],
};

export function canMove(from: LegStatus, to: LegStatus): boolean {
  return MOVES[from].includes(to);
}

export function directionsFor(choice: DirectionChoice): Direction[] {
  return choice === "both" ? [...DIRECTIONS] : [choice];
}

/** The reverse of directionsFor. Undefined when there are no rides at all. */
export function choiceFor(directions: Direction[]): DirectionChoice | undefined {
  return directions.length === 2 ? "both" : directions[0];
}

/**
 * Where a new ride starts. Late rides and rides without an adult wait for the
 * coordinator. When the coordinator adds the ride, they already know it is
 * late, so only the adult rule applies.
 */
export function startingStatus(ride: {
  isLate: boolean;
  adultTravelling: boolean;
  addedByCoordinator: boolean;
}): "held" | "open" {
  if (!ride.adultTravelling) return "held";
  return ride.isLate && !ride.addedByCoordinator ? "held" : "open";
}

/**
 * Where a ride goes when its driver gives it back. Someone travelling without
 * an adult goes to the coordinator, never to the list all drivers see (18.7).
 */
export const statusWithoutDriver = (adultTravelling: boolean): "open" | "held" =>
  adultTravelling ? "open" : "held";

/** A past ride counts as done even if nobody tapped "Dropped off". */
export function settledStatus(status: LegStatus, isPast: boolean): LegStatus {
  return isPast && (status === "confirmed" || status === "picked_up") ? "completed" : status;
}

/** Whether any of someone's rides is still to come, or under way. */
export const hasRideLeft = (statuses: LegStatus[]): boolean =>
  statuses.some((status) => status !== "completed" && status !== "cancelled");

export type SundayTimes = {
  /** "2027-01-10" */
  date: string;
  /** "HH:MM", Toronto time. */
  pickupStart: string;
  pickupEnd: string;
  cutoffAt: Date;
  isCancelled: boolean;
};

/** What can still be asked for. The cutoff is soft, but these limits are not. */
export function openDirections(sunday: SundayTimes, now: Date): Direction[] {
  if (sunday.isCancelled) return [];
  // The ride home can be asked for until the day ends.
  if (torontoDate(now) > sunday.date) return [];
  const canStillReachChurch = readyTimes(sunday, now).length > 0;
  return canStillReachChurch ? [...DIRECTIONS] : ["from_church"];
}

/** Quarter-hour choices inside the pickup window that have not already passed. */
export function readyTimes(sunday: SundayTimes, now: Date): string[] {
  const times: string[] = [];
  const end = toMinutes(sunday.pickupEnd);
  for (let minutes = toMinutes(sunday.pickupStart); minutes <= end; minutes += 15) {
    const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    if (torontoMoment(sunday.date, time) >= now) times.push(time);
  }
  return times;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** "09:15" as minutes since midnight. */
export function toMinutes(time: string): number {
  const [hours = "0", minutes = "0"] = time.split(":");
  return Number(hours) * 60 + Number(minutes);
}

/** An offer holds its seats, and a finished ride keeps them, so neither is reused by accident. */
export const SEAT_STATUSES: readonly LegStatus[] = [
  "offered",
  "confirmed",
  "picked_up",
  "completed",
];

/**
 * Seats left in one car for one Sunday, direction and trip. Pass only the
 * rides that match all of those.
 */
export function seatsLeft(
  seatsOffered: number,
  rides: { status: LegStatus; headcount: number }[],
): number {
  const taken = rides
    .filter((ride) => SEAT_STATUSES.includes(ride.status))
    .reduce((total, ride) => total + ride.headcount, 0);
  return seatsOffered - taken;
}

// ---------------------------------------------------------------- Cars

/** What a driver offers for one Sunday. Each trip has its own full set of seats. */
export type Car = {
  seats: number;
  toChurch: boolean;
  fromChurch: boolean;
  maxTrips: number;
};
export type CarRide = {
  status: LegStatus;
  headcount: number;
  direction: Direction;
  tripNumber: number | null;
};

type Ways = Pick<Car, "toChurch" | "fromChurch">;

export const goesThatWay = (car: Ways, direction: Direction) =>
  direction === "to_church" ? car.toChurch : car.fromChurch;

/**
 * The ways someone would both ride and drive on one Sunday, which has to be
 * none (18.7). Riding one way and driving the other is fine.
 */
export const waysThatClash = (driving: Ways | null | undefined, riding: Direction[]) =>
  driving ? riding.filter((direction) => goesThatWay(driving, direction)) : [];

const TRIPS = [1, 2];

/** Seats free on each trip a driver makes in one direction. */
export function freeSeats(car: Car, rides: CarRide[], direction: Direction) {
  if (!goesThatWay(car, direction)) return [];
  return TRIPS.filter((trip) => trip <= car.maxTrips).map((trip) => ({
    trip,
    free: seatsLeft(
      car.seats,
      rides.filter((ride) => ride.direction === direction && ride.tripNumber === trip),
    ),
  }));
}

/** The first trip with room for the whole group, who always stay together. */
export function tripWithRoom(
  car: Car,
  rides: CarRide[],
  direction: Direction,
  headcount: number,
): number | null {
  return freeSeats(car, rides, direction).find(({ free }) => free >= headcount)?.trip ?? null;
}

/** How close a ride is to where a driver starts from. */
export type Distance = "same" | "near" | "elsewhere";
type Place = { landmarkId: string | null; zone: string | null };

export function howNear(driver: Place, ride: Place): Distance {
  if (driver.landmarkId && driver.landmarkId === ride.landmarkId) return "same";
  return driver.zone && driver.zone === ride.zone ? "near" : "elsewhere";
}

const NEARNESS: Record<Distance, number> = { same: 0, near: 1, elsewhere: 2 };
export const nearestFirst = (a: Distance, b: Distance) => NEARNESS[a] - NEARNESS[b];

/** The largest group a driver could still take one way. */
export const mostFree = (car: Car, rides: CarRide[], direction: Direction) =>
  Math.max(0, ...freeSeats(car, rides, direction).map(({ free }) => free));

/**
 * Which rides stop fitting when a driver offers less than before. "must" rides
 * have to go, because that direction or trip is gone. For the others the driver
 * chooses, since the app never picks silently (SPEC.md 7.5).
 */
export function ridesThatNoLongerFit<Ride extends CarRide>(
  car: Car,
  rides: Ride[],
): { ride: Ride; must: boolean }[] {
  return rides.flatMap((ride) => {
    if (!SEAT_STATUSES.includes(ride.status)) return [];
    const trip = freeSeats(car, rides, ride.direction).find(
      (each) => each.trip === ride.tripNumber,
    );
    if (!trip) return { ride, must: true };
    return trip.free < 0 ? { ride, must: false } : [];
  });
}
