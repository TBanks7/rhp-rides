/**
 * Ride requests: making, repeating, changing and cancelling them.
 *
 * Every function checks who is asking. Reading is in lib/rider.ts and
 * lib/board.ts. The rules themselves are in lib/rides.ts. This file applies
 * them inside database transactions.
 *
 * Locks are always taken in this order, so two people acting at once cannot
 * block each other forever: the person, the Sunday, drivers' availability,
 * then rides.
 */
import "server-only";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import {
  NotAllowedError,
  type CoordinatorViewer,
  type PersonViewer,
  type Viewer,
} from "./auth";
import { currentTime } from "./clock";
import { decryptText, encryptText, phoneLookup } from "./crypto";
import { isPastCutoff } from "./dates";
import { getDb, isUniqueViolation, type Database } from "./db";
import {
  canMove,
  directionsFor,
  openDirections,
  readyTimes,
  SEAT_STATUSES,
  seatsLeft,
  startingStatus,
  waysThatClash,
  type Direction,
  type LegStatus,
} from "./rides";
import {
  auditLog,
  availability,
  people,
  rideLegs,
  rideRequests,
  riderSkips,
  services,
} from "./schema";
import type { Sunday } from "./sundays";
import type { FieldErrors, PersonInput, RideInput } from "./validation";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** The parts of a viewer the audit log needs. A newcomer has no session yet. */
type Recorded = { role: "person"; personId: string } | { role: "coordinator" };
type Leg = typeof rideLegs.$inferSelect;
type RequestRow = typeof rideRequests.$inferSelect;

/** Who is making a change. The coordinator may act for anyone, others only for themselves. */
type Actor = PersonViewer | CoordinatorViewer;

/** Refuses to go on unless this is the coordinator or the person themselves. */
export function requireSelfOrCoordinator(
  viewer: Viewer,
  personId: string,
): asserts viewer is Actor {
  if (viewer?.role === "coordinator") return;
  if (viewer?.role === "person" && viewer.personId === personId) return;
  throw new NotAllowedError();
}

/** The same question about a record. "No" is treated as "not found", so nothing is given away. */
export const mayTouch = (viewer: Actor, request: { personId: string }) =>
  viewer.role === "coordinator" || viewer.personId === request.personId;

export type SaveResult =
  | { status: "saved" }
  /** Something in the form needs fixing. */
  | { status: "invalid"; errors: FieldErrors }
  /** The confirmed driver has no room for this many more people. */
  | { status: "no-room"; extraPeople: number }
  /** They are driving that way themselves this Sunday. */
  | { status: "driving"; directions: Direction[]; personId: string }
  | { status: "not-found" };

// ---------------------------------------------------------------- Addresses

/** A unit or buzzer goes on a second line. Neither part can contain a line break. */
const joinAddress = ({ address, unit }: { address: string; unit: string }) =>
  unit ? `${address}\n${unit}` : address;

export function readAddress(
  stored: string | null,
  field: "person.address" | "request.address",
) {
  const [address = "", unit = ""] = stored ? decryptText(stored, field).split("\n") : [];
  return { address, unit };
}

/** For showing on one line. */
export const addressLine = ({ address, unit }: { address: string; unit: string }) =>
  unit ? `${address}, ${unit}` : address;

// ---------------------------------------------------------------- Checking and writing

/** Checks what the form alone cannot know: what is still possible for this Sunday. */
export function checkTiming(
  input: RideInput,
  sunday: Sunday,
  now: Date,
  existing?: { directions: Direction[]; readyFrom: string | null },
): FieldErrors {
  const possible = openDirections(sunday, now);
  for (const direction of directionsFor(input.direction)) {
    // Keeping a ride they already have is always fine.
    if (possible.includes(direction) || existing?.directions.includes(direction)) continue;
    return {
      direction: possible.length
        ? "Rides to church have finished for today. You can still ask for a ride home."
        : "Rides for this Sunday are closed.",
    };
  }
  if (input.direction === "from_church") return {};
  if (!input.readyFrom) return { readyFrom: "Choose a time" };
  const isAllowed =
    readyTimes(sunday, now).includes(input.readyFrom) ||
    existing?.readyFrom === input.readyFrom;
  return isAllowed ? {} : { readyFrom: "Choose a time inside the pickup window" };
}

/**
 * Holds this Sunday steady while a request is saved, so the coordinator cannot
 * cancel it halfway through. Several requests can share the hold.
 */
export async function holdSunday(
  tx: Transaction,
  sunday: Pick<Sunday, "id">,
): Promise<boolean> {
  const [row] = await tx
    .select({ isCancelled: services.isCancelled })
    .from(services)
    .where(eq(services.id, sunday.id))
    .for("share");
  return row !== undefined && !row.isCancelled;
}

/**
 * Makes one person's changes happen one at a time, so asking for a ride and
 * offering to drive at the same moment cannot both slip through.
 *
 * Not a plain "update" lock. Taking a ride points at the driver's row while
 * holding their car, and must not have to wait here.
 */
export const lockPerson = (tx: Transaction, personId: string) =>
  tx.select({ id: people.id }).from(people).where(eq(people.id, personId)).for("no key update");

/** Which of these ways this person has said they are driving. Lock the person first. */
async function alsoDriving(
  tx: Transaction,
  personId: string,
  sunday: Pick<Sunday, "id">,
  riding: Direction[],
) {
  const [answer] = await tx
    .select({ toChurch: availability.toChurch, fromChurch: availability.fromChurch })
    .from(availability)
    .innerJoin(people, eq(people.id, availability.personId))
    .where(
      and(
        eq(availability.serviceId, sunday.id),
        eq(availability.personId, personId),
        eq(availability.isAvailable, true),
        // A paused driver keeps their answer but drives nobody.
        eq(people.driverStatus, "approved"),
      ),
    );
  return waysThatClash(answer, riding);
}

const record = (tx: Transaction, actor: Recorded, action: string, targetId: string) =>
  tx.insert(auditLog).values({
    actorRole: actor.role,
    actorPersonId: actor.role === "person" ? actor.personId : null,
    action,
    targetType: "ride_request",
    targetId,
  });

/** Keeps "same as usual" up to date with whatever they last asked for. */
function rememberUsual(tx: Transaction, personId: string, input: RideInput) {
  return tx
    .update(people)
    .set({
      addressEncrypted: encryptText(joinAddress(input), "person.address"),
      landmarkId: input.landmarkId,
      usualHeadcount: input.headcount,
      usualDirection: input.direction,
      lastActiveAt: currentTime(),
    })
    .where(eq(people.id, personId));
}

const requestFields = (input: RideInput) => ({
  headcount: input.headcount,
  readyFrom: input.direction === "from_church" ? null : input.readyFrom,
  landmarkId: input.landmarkId,
  addressEncrypted: encryptText(joinAddress(input), "request.address"),
  carSeat: input.carSeat,
  adultTravelling: input.adultTravelling,
  noteEncrypted: input.note ? encryptText(input.note, "request.note") : null,
});

/** Saves a new request with its one or two rides. */
async function insertRequest(
  tx: Transaction,
  actor: Recorded,
  personId: string,
  sunday: Sunday,
  input: RideInput,
) {
  const isLate = isPastCutoff(currentTime(), sunday.cutoffAt);
  const addedByCoordinator = actor.role === "coordinator";
  const [request] = await tx
    .insert(rideRequests)
    .values({
      ...requestFields(input),
      serviceId: sunday.id,
      personId,
      isLate,
      source: addedByCoordinator ? "coordinator" : "rider",
      createdAt: currentTime(),
    })
    .returning({ id: rideRequests.id });
  if (!request) throw new Error("The request was not saved");

  const status = startingStatus({
    isLate,
    adultTravelling: input.adultTravelling,
    addedByCoordinator,
  });
  await tx.insert(rideLegs).values(
    directionsFor(input.direction).map((direction) => ({
      requestId: request.id,
      serviceId: sunday.id,
      direction,
      status,
    })),
  );
  await rememberUsual(tx, personId, input);
  // Asking for a ride replaces an earlier "Not this week".
  await tx
    .delete(riderSkips)
    .where(and(eq(riderSkips.personId, personId), eq(riderSkips.serviceId, sunday.id)));
  await record(tx, actor, "request_made", request.id);
}

const CLOSED: SaveResult = {
  status: "invalid",
  errors: { direction: "Rides for this Sunday are closed." },
};

/** Saves a request for someone already in the database. Used by riders and the coordinator. */
export async function saveNewRequest(
  viewer: Viewer,
  personId: string,
  sunday: Sunday,
  input: RideInput,
): Promise<SaveResult> {
  requireSelfOrCoordinator(viewer, personId);
  const errors = checkTiming(input, sunday, currentTime());
  if (Object.keys(errors).length > 0) return { status: "invalid", errors };
  try {
    return await getDb().transaction(async (tx): Promise<SaveResult> => {
      await lockPerson(tx, personId);
      if (!(await holdSunday(tx, sunday))) return CLOSED;
      const clash = await alsoDriving(tx, personId, sunday, directionsFor(input.direction));
      if (clash.length > 0) return { status: "driving", directions: clash, personId };
      await insertRequest(tx, viewer, personId, sunday, input);
      return { status: "saved" };
    });
  } catch (error) {
    // A double tap: the first one already saved this request.
    if (isUniqueViolation(error, "ride_requests_one_active")) return { status: "saved" };
    throw error;
  }
}

/**
 * Saves a new person and their first request together, so neither exists
 * without the other. A phone number that is already known changes nothing and
 * is not mentioned: the coordinator sees a possible duplicate instead (11.6).
 *
 * Open to everyone, because this is how a new rider starts. It can only add.
 */
export async function saveNewPersonAndRequest(
  viewer: Viewer,
  person: PersonInput,
  sunday: Sunday,
  input: RideInput,
): Promise<SaveResult & { personId?: string }> {
  const errors = checkTiming(input, sunday, currentTime());
  if (Object.keys(errors).length > 0) return { status: "invalid", errors };
  return getDb().transaction(async (tx) => {
    if (!(await holdSunday(tx, sunday))) return CLOSED;
    const now = currentTime();
    const isCoordinator = viewer?.role === "coordinator";
    const [saved] = await tx
      .insert(people)
      .values({
        ...personFields(person),
        // Someone added over the phone has not ticked the box themselves.
        consentedAt: isCoordinator ? null : now,
        lastActiveAt: now,
      })
      .returning({ id: people.id });
    if (!saved) throw new Error("The person was not saved");
    await insertRequest(
      tx,
      isCoordinator ? viewer : { role: "person", personId: saved.id },
      saved.id,
      sunday,
      input,
    );
    return { status: "saved", personId: saved.id };
  });
}

export const personFields = (person: PersonInput) => ({
  firstName: person.firstName,
  lastName: person.lastName,
  phoneEncrypted: encryptText(person.phone, "person.phone"),
  phoneLookup: phoneLookup(person.phone),
});

// ---------------------------------------------------------------- Changing

/** Thrown to start again when a driver changed between reading and locking. */
class DriverChangedError extends Error {}

/**
 * Locks a request's drivers and rides, in that order. The drivers have to be
 * read before they can be locked, so if one changed in between, start again.
 * `alsoCarOf` locks one more driver together with them, in the same order.
 */
export async function lockRides(
  tx: Transaction,
  request: Pick<RequestRow, "id" | "serviceId">,
  alsoCarOf: string[] = [],
) {
  const active = and(eq(rideLegs.requestId, request.id), ne(rideLegs.status, "cancelled"));
  const driversOf = (legs: { driverId: string | null }[]) =>
    legs.flatMap((leg) => leg.driverId ?? []);

  const before = driversOf(
    await tx.select({ driverId: rideLegs.driverId }).from(rideLegs).where(active),
  );
  const drivers = [...before, ...alsoCarOf];
  const cars = drivers.length
    ? await tx
        .select()
        .from(availability)
        .where(
          and(
            eq(availability.serviceId, request.serviceId),
            inArray(availability.personId, drivers),
          ),
        )
        .orderBy(asc(availability.personId))
        .for("update")
    : [];
  const legs = await tx
    .select()
    .from(rideLegs)
    .where(active)
    .orderBy(asc(rideLegs.id))
    .for("update");
  if (driversOf(legs).some((driver) => !before.includes(driver)))
    throw new DriverChangedError();
  return { legs, cars };
}

export async function withRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof DriverChangedError) || attempt === 3) throw error;
    }
  }
}

/** How many of these people would not fit in the cars already arranged. */
async function peopleWithoutSeats(
  tx: Transaction,
  legs: Leg[],
  cars: (typeof availability.$inferSelect)[],
  headcount: number,
): Promise<number> {
  let shortage = 0;
  for (const leg of legs) {
    if (!leg.driverId || !leg.tripNumber || leg.status === "completed") continue;
    const others = await tx
      .select({ status: rideLegs.status, headcount: rideRequests.headcount })
      .from(rideLegs)
      .innerJoin(rideRequests, eq(rideRequests.id, rideLegs.requestId))
      .where(
        and(
          eq(rideLegs.serviceId, leg.serviceId),
          eq(rideLegs.driverId, leg.driverId),
          eq(rideLegs.direction, leg.direction),
          eq(rideLegs.tripNumber, leg.tripNumber),
          ne(rideLegs.requestId, leg.requestId),
          inArray(rideLegs.status, [...SEAT_STATUSES]),
        ),
      );
    const seats = cars.find((car) => car.personId === leg.driverId)?.seats ?? 0;
    shortage = Math.max(shortage, headcount - seatsLeft(seats, others));
  }
  return shortage;
}

/** Everything about the driver, emptied when a ride leaves their car. */
export const withoutDriver = {
  driverId: null,
  tripNumber: null,
  confirmedAt: null,
  offeredAt: null,
  riderReadyAt: null,
  onMyWayAt: null,
} as const;

/**
 * Applies a changed form to an existing request (SPEC.md 7.4). Either all of
 * it is saved or none of it.
 */
export async function changeRequest(
  viewer: Viewer,
  requestId: string,
  sunday: Sunday,
  input: RideInput,
): Promise<SaveResult> {
  if (!viewer) throw new NotAllowedError();
  return withRetry(() =>
    getDb().transaction(async (tx): Promise<SaveResult> => {
      const [owner] = await tx
        .select({ personId: rideRequests.personId })
        .from(rideRequests)
        .where(eq(rideRequests.id, requestId));
      if (!owner || !mayTouch(viewer, owner)) return { status: "not-found" };
      await lockPerson(tx, owner.personId);
      const isOn = await holdSunday(tx, sunday);
      const [request] = await tx
        .select()
        .from(rideRequests)
        .where(and(eq(rideRequests.id, requestId), isNull(rideRequests.cancelledAt)));
      if (!request || request.serviceId !== sunday.id || !mayTouch(viewer, request)) {
        return { status: "not-found" };
      }
      if (!isOn) return CLOSED;

      const { legs, cars } = await lockRides(tx, request);
      // Once someone is in the car, the details are history.
      if (legs.some((leg) => leg.status === "picked_up" || leg.status === "completed")) {
        return {
          status: "invalid",
          errors: { direction: "This ride has started. Ask the coordinator to help." },
        };
      }

      const now = currentTime();
      const errors = checkTiming(input, sunday, now, {
        directions: legs.map((leg) => leg.direction),
        readyFrom: request.readyFrom?.slice(0, 5) ?? null,
      });
      if (Object.keys(errors).length > 0) return { status: "invalid", errors };

      const wanted = directionsFor(input.direction);
      const kept = legs.filter((leg) => wanted.includes(leg.direction));
      const dropped = legs.filter((leg) => !wanted.includes(leg.direction));
      const added = wanted.filter((way) => !legs.some((leg) => leg.direction === way));
      const clash = await alsoDriving(tx, request.personId, sunday, added);
      if (clash.length > 0) {
        return { status: "driving", directions: clash, personId: request.personId };
      }
      const adultLeft = request.adultTravelling && !input.adultTravelling;

      // More people must fit in the car, or the whole change is refused and
      // the original booking stands. A ride going back to the coordinator
      // leaves its car, so it needs no check.
      if (input.headcount > request.headcount && !adultLeft) {
        const extraPeople = await peopleWithoutSeats(tx, kept, cars, input.headcount);
        if (extraPeople > 0) return { status: "no-room", extraPeople };
      }

      await tx
        .update(rideRequests)
        .set(requestFields(input))
        .where(eq(rideRequests.id, request.id));
      for (const leg of dropped) await moveLeg(tx, leg, "cancelled");
      for (const leg of kept) {
        if (adultLeft && leg.status !== "held") {
          await moveLeg(tx, leg, "held", {
            ...withoutDriver,
            detailsChangedAt: now,
            // So the board can say who had it and needs telling. An offer that
            // was never answered needs no mention.
            lastDriverId: leg.status === "confirmed" ? leg.driverId : null,
            releasedAt: null,
            offerDeclinedAt: null,
          });
        } else {
          await tx
            .update(rideLegs)
            .set({ detailsChangedAt: now })
            .where(eq(rideLegs.id, leg.id));
        }
      }
      if (added.length > 0) {
        const isLate = isPastCutoff(now, sunday.cutoffAt);
        const status = startingStatus({
          isLate,
          adultTravelling: input.adultTravelling,
          addedByCoordinator: viewer.role === "coordinator",
        });
        await tx.insert(rideLegs).values(
          added.map((direction) => ({
            requestId: request.id,
            serviceId: sunday.id,
            direction,
            status,
          })),
        );
        if (isLate) {
          await tx
            .update(rideRequests)
            .set({ isLate: true })
            .where(eq(rideRequests.id, request.id));
        }
      }
      await rememberUsual(tx, request.personId, input);
      await record(tx, viewer, "request_changed", request.id);
      return { status: "saved" };
    }),
  );
}

/** Moves one ride to a new status, refusing any move SPEC.md 7.1 does not allow. */
export async function moveLeg(
  tx: Transaction,
  leg: Pick<Leg, "id" | "status">,
  to: LegStatus,
  extra: Partial<typeof rideLegs.$inferInsert> = {},
) {
  if (!canMove(leg.status, to)) throw new Error(`A ride cannot go from ${leg.status} to ${to}`);
  const moved = await tx
    .update(rideLegs)
    .set({ ...extra, status: to })
    .where(and(eq(rideLegs.id, leg.id), eq(rideLegs.status, leg.status)))
    .returning({ id: rideLegs.id });
  // Cannot happen while the locks are used properly. Better to undo everything
  // than to bring back a ride that someone else just cancelled.
  if (moved.length === 0) throw new Error("This ride changed at the same moment");
}

/** Cancels one direction, or everything that has not started. */
export async function cancelRides(
  viewer: Viewer,
  requestId: string,
  which: Direction | "all",
): Promise<boolean> {
  if (!viewer) throw new NotAllowedError();
  return withRetry(() =>
    getDb().transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(rideRequests)
        .where(and(eq(rideRequests.id, requestId), isNull(rideRequests.cancelledAt)));
      if (!request || !mayTouch(viewer, request)) return false;
      const { legs } = await lockRides(tx, request);
      const chosen = legs.filter(
        (leg) =>
          (which === "all" || leg.direction === which) && canMove(leg.status, "cancelled"),
      );
      if (chosen.length === 0) return false;
      await cancelLocked(tx, viewer, request.id, legs, chosen);
      return true;
    }),
  );
}

/** Cancels some of a request's rides, and the whole request when none are left. */
export async function cancelLocked(
  tx: Transaction,
  viewer: Actor,
  requestId: string,
  legs: Leg[],
  chosen: Leg[],
) {
  for (const leg of chosen) await moveLeg(tx, leg, "cancelled");
  if (chosen.length === legs.length) {
    await tx
      .update(rideRequests)
      .set({ cancelledAt: currentTime() })
      .where(eq(rideRequests.id, requestId));
  }
  await record(tx, viewer, "ride_cancelled", requestId);
}
