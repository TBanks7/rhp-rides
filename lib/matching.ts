/**
 * Putting rides into cars and taking them out: drivers' answers for a Sunday,
 * taking, offering, giving back, and progress on the day.
 *
 * Every function checks who is asking. Two people often tap at the same
 * moment, so each change locks the driver's row for that Sunday, then the
 * rides, and only then checks the rules. The order is the same everywhere (see
 * lib/requests.ts), so nobody can block anybody else forever.
 */
import "server-only";
import { and, asc, eq, gte, inArray, isNull, ne } from "drizzle-orm";
import {
  NotAllowedError,
  requireCoordinator,
  requirePerson,
  type PersonViewer,
  type Viewer,
} from "./auth";
import { currentTime } from "./clock";
import { currentSunday, torontoDate } from "./dates";
import { getDb, type Database } from "./db";
import {
  cancelLocked,
  holdSunday,
  lockPerson,
  lockRides,
  moveLeg,
  requireSelfOrCoordinator,
  withoutDriver,
  withRetry,
  type Transaction,
} from "./requests";
import {
  canMove,
  freeSeats,
  goesThatWay,
  mostFree,
  openDirections,
  ridesThatNoLongerFit,
  SEAT_STATUSES,
  statusWithoutDriver,
  tripWithRoom,
  waysThatClash,
  type Car,
  type Direction,
  type LegStatus,
} from "./rides";
import { auditLog, availability, people, rideLegs, rideRequests, services } from "./schema";
import { getThisSunday } from "./sundays";
import type { AvailabilityInput } from "./validation";

type Leg = typeof rideLegs.$inferSelect;
type Reader = Database | Transaction;

// ---------------------------------------------------------------- Who may drive

export async function isApprovedDriver(db: Reader, personId: string): Promise<boolean> {
  const [person] = await db
    .select({ status: people.driverStatus })
    .from(people)
    .where(eq(people.id, personId));
  return person?.status === "approved";
}

/**
 * The check behind everything drivers see or do: approved by the coordinator,
 * on a phone that opened their private link. Read fresh each time, so pausing
 * someone works at once.
 */
export async function requireDriver(
  viewer: Viewer,
  db: Reader = getDb(),
): Promise<PersonViewer> {
  requirePerson(viewer);
  if (!viewer.isLinked || !(await isApprovedDriver(db, viewer.personId))) {
    throw new NotAllowedError();
  }
  return viewer;
}

// ---------------------------------------------------------------- Reading a car

/** A driver's answer for one Sunday, locked until this change is finished. */
async function lockCar(tx: Transaction, serviceId: string, driverId: string) {
  const [car] = await tx
    .select()
    .from(availability)
    .where(and(eq(availability.serviceId, serviceId), eq(availability.personId, driverId)))
    .for("update");
  return car;
}

/** An answer as the rules need it, or null when it is a "no". */
export const toCar = (row: typeof availability.$inferSelect | undefined): Car | null =>
  row?.isAvailable && row.seats
    ? {
        seats: row.seats,
        toChurch: row.toChurch,
        fromChurch: row.fromChurch,
        maxTrips: row.maxTrips,
      }
    : null;

/** Every ride holding seats in one driver's car. */
export async function ridesInCar(db: Reader, serviceId: string, driverId: string) {
  const rows = await db
    .select({ leg: rideLegs, request: rideRequests })
    .from(rideLegs)
    .innerJoin(rideRequests, eq(rideRequests.id, rideLegs.requestId))
    .where(
      and(
        eq(rideLegs.serviceId, serviceId),
        eq(rideLegs.driverId, driverId),
        inArray(rideLegs.status, [...SEAT_STATUSES]),
      ),
    )
    .orderBy(asc(rideLegs.id));
  return rows.map(({ leg, request }) => ({
    ...leg,
    headcount: request.headcount,
    adultTravelling: request.adultTravelling,
  }));
}

const record = (tx: Transaction, viewer: Viewer, action: string, targetId: string) =>
  tx.insert(auditLog).values({
    actorRole: viewer?.role ?? "system",
    actorPersonId: viewer?.role === "person" ? viewer.personId : null,
    action,
    targetType: action.startsWith("availability") ? "person" : "ride_request",
    targetId,
  });

// ---------------------------------------------------------------- Taking and offering

export type TakeResult =
  | { status: "taken" }
  /** Someone else was quicker, or the rider cancelled. */
  | { status: "gone" }
  | { status: "no-room"; needs: number; has: number }
  /** The driver has not said yes for this Sunday and direction. */
  | { status: "not-driving" };

/**
 * Puts one or both directions of a request into a car, or none of them.
 * `from` lists the statuses a ride may have now.
 */
async function putInCar(
  tx: Transaction,
  viewer: Viewer,
  driverId: string,
  requestId: string,
  directions: Direction[],
  options: { from: LegStatus[]; to: "offered" | "confirmed" },
): Promise<TakeResult> {
  const sunday = await getThisSunday();
  if (!(await holdSunday(tx, sunday))) return { status: "gone" };
  const car = toCar(await lockCar(tx, sunday.id, driverId));
  // Read after locking the car. Pausing a driver changes this first and then
  // needs the same lock, so one of the two always sees the other.
  if (!(await isApprovedDriver(tx, driverId))) throw new NotAllowedError();
  if (!car || !directions.every((direction) => goesThatWay(car, direction))) {
    return { status: "not-driving" };
  }
  // Only possible when they asked for a ride while paused as a driver. Saying
  // again that they can drive sorts it out.
  if (waysThatClash(car, await ridingWays(tx, sunday.id, driverId)).length > 0) {
    return { status: "not-driving" };
  }

  const legs = await tx
    .select()
    .from(rideLegs)
    .where(
      and(
        eq(rideLegs.requestId, requestId),
        eq(rideLegs.serviceId, sunday.id),
        inArray(rideLegs.direction, directions),
        inArray(rideLegs.status, options.from),
      ),
    )
    .orderBy(asc(rideLegs.id))
    .for("update");
  // Read after the lock, because a rider may just have changed the headcount.
  const [request] = await tx
    .select()
    .from(rideRequests)
    .where(and(eq(rideRequests.id, requestId), isNull(rideRequests.cancelledAt)));
  if (!request || legs.length !== directions.length) return { status: "gone" };
  // Nobody drives themselves.
  if (request.personId === driverId) return { status: "gone" };
  // Without an adult travelling, only the coordinator chooses the driver (18.7).
  if (viewer?.role !== "coordinator" && !request.adultTravelling) return { status: "gone" };

  const rides = await ridesInCar(tx, sunday.id, driverId);
  const now = currentTime();
  const placed = legs.map((leg) => ({
    leg,
    trip: tripWithRoom(car, rides, leg.direction, request.headcount),
  }));
  const full = placed.find(({ trip }) => trip === null);
  if (full) {
    const has = mostFree(car, rides, full.leg.direction);
    return { status: "no-room", needs: request.headcount, has };
  }
  for (const { leg, trip } of placed) {
    const seat = {
      driverId,
      tripNumber: trip,
      lastDriverId: driverId,
      byCoordinator: viewer?.role === "coordinator",
    };
    // A held ride always passes through "offered", even when already agreed.
    if (options.to === "offered" || leg.status === "held") {
      await moveLeg(tx, leg, "offered", {
        ...seat,
        offerDeclinedAt: null,
        // Empty when they agreed by phone, because then nobody is waiting to be asked.
        offeredAt: options.to === "offered" ? now : null,
      });
      if (options.to === "offered") continue;
      await moveLeg(tx, { ...leg, status: "offered" }, "confirmed", confirmedNow(now));
    } else {
      await moveLeg(tx, leg, "confirmed", { ...seat, ...confirmedNow(now) });
    }
  }
  return { status: "taken" };
}

/** The ways this person has asked to be driven themselves. */
async function ridingWays(tx: Transaction, serviceId: string, personId: string) {
  const rows = await tx
    .select({ direction: rideLegs.direction })
    .from(rideLegs)
    .innerJoin(rideRequests, eq(rideRequests.id, rideLegs.requestId))
    .where(
      and(
        eq(rideLegs.serviceId, serviceId),
        eq(rideRequests.personId, personId),
        ne(rideLegs.status, "cancelled"),
      ),
    );
  return rows.map((row) => row.direction);
}

const confirmedNow = (now: Date) => ({
  confirmedAt: now,
  releasedAt: null,
  offerDeclinedAt: null,
  // "Updated" is about changes made after the driver agreed.
  detailsChangedAt: null,
});

/** "Take this ride". */
export async function takeRide(
  viewer: Viewer,
  requestId: string,
  directions: Direction[],
): Promise<TakeResult> {
  const driver = await requireDriver(viewer);
  // The same limit as the list: no rides to church once pickup has ended.
  const possible = openDirections(await getThisSunday(), currentTime());
  if (directions.length === 0 || !directions.every((way) => possible.includes(way))) {
    return { status: "gone" };
  }
  return getDb().transaction(async (tx) => {
    const result = await putInCar(tx, driver, driver.personId, requestId, directions, {
      from: ["open"],
      to: "confirmed",
    });
    if (result.status === "taken") await record(tx, driver, "ride_taken", requestId);
    return result;
  });
}

/**
 * The coordinator asks one driver. The seats are held until they answer.
 * `hasAgreed` is for a driver who already said yes by phone.
 */
export async function offerRide(
  viewer: Viewer,
  requestId: string,
  driverId: string,
  directions: Direction[],
  hasAgreed: boolean,
): Promise<TakeResult> {
  requireCoordinator(viewer);
  if (directions.length === 0) return { status: "gone" };
  // Checked again inside. Here it turns a stale page into a friendly answer.
  if (!(await isApprovedDriver(getDb(), driverId))) return { status: "not-driving" };
  return getDb().transaction(async (tx) => {
    const result = await putInCar(tx, viewer, driverId, requestId, directions, {
      from: ["open", "held"],
      to: hasAgreed ? "confirmed" : "offered",
    });
    if (result.status === "taken") {
      await record(tx, viewer, hasAgreed ? "ride_assigned" : "ride_offered", requestId);
    }
    return result;
  });
}

// ---------------------------------------------------------------- Giving rides back

type RideToReturn = Pick<Leg, "id" | "status" | "driverId">;

/** Takes a ride out of its car and sends it back for another driver. */
async function giveBack(
  tx: Transaction,
  viewer: Viewer,
  ride: RideToReturn,
  adultTravelling: boolean,
  why: "released" | "declined" | "withdrawn",
) {
  const now = currentTime();
  await moveLeg(tx, ride, statusWithoutDriver(adultTravelling), {
    ...withoutDriver,
    // An offer the coordinator took back is as if it never happened.
    lastDriverId: why === "withdrawn" ? null : ride.driverId,
    byCoordinator: viewer?.role === "coordinator",
    ...(why === "released" && { releasedAt: now }),
    ...(why === "declined" && { offerDeclinedAt: now }),
  });
}

/** Rides in this driver's car for one request, with the car already locked. */
async function ownRides(
  tx: Transaction,
  driver: PersonViewer,
  requestId: string,
  status: LegStatus,
) {
  const sunday = await getThisSunday();
  if (!(await holdSunday(tx, sunday))) return [];
  await lockCar(tx, sunday.id, driver.personId);
  const rides = await ridesInCar(tx, sunday.id, driver.personId);
  return rides.filter((ride) => ride.requestId === requestId && ride.status === status);
}

/** "I can't take this one". False means there was nothing to give back. */
export async function releaseRide(
  viewer: Viewer,
  requestId: string,
  directions: Direction[],
): Promise<boolean> {
  const driver = await requireDriver(viewer);
  return getDb().transaction(async (tx) => {
    const rides = (await ownRides(tx, driver, requestId, "confirmed")).filter((ride) =>
      directions.includes(ride.direction),
    );
    for (const ride of rides)
      await giveBack(tx, driver, ride, ride.adultTravelling, "released");
    if (rides.length > 0) await record(tx, driver, "ride_released", requestId);
    return rides.length > 0;
  });
}

/** A driver's answer to an offer. False means the offer is no longer there. */
export async function answerOffer(
  viewer: Viewer,
  requestId: string,
  accepts: boolean,
): Promise<boolean> {
  const driver = await requireDriver(viewer);
  return getDb().transaction(async (tx) => {
    const rides = await ownRides(tx, driver, requestId, "offered");
    for (const ride of rides) {
      if (accepts) await moveLeg(tx, ride, "confirmed", confirmedNow(currentTime()));
      else await giveBack(tx, driver, ride, ride.adultTravelling, "declined");
    }
    if (rides.length > 0) {
      await record(tx, driver, accepts ? "offer_accepted" : "offer_declined", requestId);
    }
    return rides.length > 0;
  });
}

/** The coordinator withdraws an offer, or takes a driver off a ride. */
export async function takeDriverOff(
  viewer: Viewer,
  requestId: string,
  direction: Direction,
): Promise<boolean> {
  requireCoordinator(viewer);
  return withRetry(() =>
    getDb().transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(rideRequests)
        .where(eq(rideRequests.id, requestId));
      if (!request || !(await holdSunday(tx, { id: request.serviceId }))) return false;
      const { legs } = await lockRides(tx, request);
      const leg = legs.find((each) => each.direction === direction);
      if (leg?.status !== "offered" && leg?.status !== "confirmed") return false;
      const why = leg.status === "offered" ? "withdrawn" : "released";
      await giveBack(tx, viewer, leg, request.adultTravelling, why);
      await record(
        tx,
        viewer,
        why === "withdrawn" ? "offer_withdrawn" : "driver_removed",
        requestId,
      );
      return true;
    }),
  );
}

/**
 * Empties a driver's car for this Sunday and later ones, when the coordinator
 * pauses or removes them. Call it after changing their status, in the same
 * transaction.
 */
export async function releaseEverything(tx: Transaction, viewer: Viewer, driverId: string) {
  const upcoming = await tx
    .select({ serviceId: services.id })
    .from(services)
    .where(gte(services.serviceDate, currentSunday(currentTime())))
    .orderBy(asc(services.serviceDate))
    .for("share");
  for (const { serviceId } of upcoming) {
    await lockCar(tx, serviceId, driverId);
    for (const ride of await ridesInCar(tx, serviceId, driverId)) {
      if (ride.status === "confirmed" || ride.status === "offered") {
        await giveBack(
          tx,
          viewer,
          ride,
          ride.adultTravelling,
          ride.status === "offered" ? "withdrawn" : "released",
        );
      }
    }
  }
}

// ---------------------------------------------------------------- A driver's answer

export type AnswerResult =
  | { status: "saved" }
  /** These rides no longer fit, so the driver has to say which ones go. */
  | { status: "choose"; rides: { requestId: string; legId: string; must: boolean }[] }
  /** More people are already in the car than the new number of seats. */
  | { status: "in-car" }
  /**
   * They have asked for a ride that way themselves. It can be cancelled, unless
   * that ride has already started.
   */
  | { status: "riding"; directions: Direction[]; hasStarted: boolean }
  | { status: "closed" };

/**
 * Saves "Can you drive this Sunday?". Null means "Not this week", which gives
 * back every ride that has not started.
 *
 * `release` lists rides to give back. `cancelRide` lists the ways the driver no
 * longer needs a ride themselves, because they agreed to drive instead.
 *
 * The coordinator can answer for a driver who said it by phone.
 */
export async function saveAnswer(
  viewer: Viewer,
  driverId: string,
  input: AvailabilityInput | null,
  release: string[] = [],
  cancelRide: Direction[] = [],
): Promise<AnswerResult> {
  requireSelfOrCoordinator(viewer, driverId);
  if (viewer.role === "person") await requireDriver(viewer);
  const sunday = await getThisSunday();

  const save = async (tx: Transaction): Promise<AnswerResult> => {
    await lockPerson(tx, driverId);
    if (!(await holdSunday(tx, sunday))) return { status: "closed" };
    // Make sure there is a row to lock. "No" is a safe placeholder.
    await tx
      .insert(availability)
      .values({ serviceId: sunday.id, personId: driverId, isAvailable: false })
      .onConflictDoNothing();
    // Someone who also asked for a ride may have a driver, whose car is locked too.
    const [request] = await tx
      .select()
      .from(rideRequests)
      .where(
        and(
          eq(rideRequests.serviceId, sunday.id),
          eq(rideRequests.personId, driverId),
          isNull(rideRequests.cancelledAt),
        ),
      );
    const own = request ? (await lockRides(tx, request, [driverId])).legs : [];
    if (!request) await lockCar(tx, sunday.id, driverId);
    if (!(await isApprovedDriver(tx, driverId))) throw new NotAllowedError();

    const clash = waysThatClash(
      input,
      own.map((leg) => leg.direction),
    );
    const clashing = own.filter((leg) => clash.includes(leg.direction));
    const hasStarted = clashing.some((leg) => !canMove(leg.status, "cancelled"));
    if (hasStarted || clash.some((direction) => !cancelRide.includes(direction))) {
      return { status: "riding", directions: clash, hasStarted };
    }

    const rides = await ridesInCar(tx, sunday.id, driverId);
    const canGo = (ride: { status: LegStatus }) =>
      ride.status === "confirmed" || ride.status === "offered";
    const going = rides.filter((ride) => canGo(ride) && (!input || release.includes(ride.id)));

    if (input) {
      const car: Car = { ...input, maxTrips: input.twoTrips ? 2 : 1 };
      const staying = rides.filter((ride) => !going.includes(ride));
      const problems = ridesThatNoLongerFit(car, staying);
      if (problems.length > 0) {
        // Only rides that have not started can go.
        const choices = ridesThatNoLongerFit(car, rides).filter(({ ride }) => canGo(ride));
        if (choices.length === 0) return { status: "in-car" };
        return {
          status: "choose",
          rides: choices.map(({ ride, must }) => ({
            requestId: ride.requestId,
            legId: ride.id,
            must,
          })),
        };
      }
      await tx
        .update(people)
        .set({ usualSeats: input.seats, drivesFromLandmarkId: input.landmarkId })
        .where(eq(people.id, driverId));
    }
    if (request && clashing.length > 0) {
      await cancelLocked(tx, viewer, request.id, own, clashing);
    }
    for (const ride of going) {
      const why = ride.status === "offered" ? "declined" : "released";
      await giveBack(tx, viewer, ride, ride.adultTravelling, why);
    }
    // When they answered decides whether they have seen the latest times.
    const updatedAt = currentTime();
    await tx
      .update(availability)
      .set(
        input
          ? {
              updatedAt,
              isAvailable: true,
              seats: input.seats,
              landmarkId: input.landmarkId,
              toChurch: input.toChurch,
              fromChurch: input.fromChurch,
              maxTrips: input.twoTrips ? 2 : 1,
            }
          : { updatedAt, isAvailable: false },
      )
      .where(and(eq(availability.serviceId, sunday.id), eq(availability.personId, driverId)));
    await record(tx, viewer, input ? "availability_yes" : "availability_no", driverId);
    return { status: "saved" };
  };
  return withRetry(() => getDb().transaction(save));
}

// ---------------------------------------------------------------- On the day

/** True on the Sunday itself, when "On my way" and "I'm ready" make sense. */
export const isToday = (date: string) => torontoDate(currentTime()) === date;

export type ProgressStep = "on-my-way" | "picked-up" | "dropped-off" | "undo";

/** Moves one ride along on the day. A step that no longer applies changes nothing. */
export async function saveProgress(
  viewer: Viewer,
  legId: string,
  step: ProgressStep,
): Promise<void> {
  const driver = await requireDriver(viewer);
  const sunday = await getThisSunday();
  if (!isToday(sunday.date)) return;
  await getDb().transaction(async (tx) => {
    if (!(await holdSunday(tx, sunday))) return;
    await lockCar(tx, sunday.id, driver.personId);
    const [leg] = await tx
      .select()
      .from(rideLegs)
      .where(
        and(
          eq(rideLegs.id, legId),
          eq(rideLegs.serviceId, sunday.id),
          eq(rideLegs.driverId, driver.personId),
        ),
      )
      .for("update");
    if (!leg) return;
    const setOnMyWay = (onMyWayAt: Date | null) =>
      tx.update(rideLegs).set({ onMyWayAt }).where(eq(rideLegs.id, leg.id));

    if (leg.status === "confirmed") {
      // A second tap keeps the first time, so the rider is told only once.
      if (step === "on-my-way" && !leg.onMyWayAt) await setOnMyWay(currentTime());
      if (step === "undo") await setOnMyWay(null);
      if (step === "picked-up") await moveLeg(tx, leg, "picked_up");
    } else if (leg.status === "picked_up") {
      if (step === "dropped-off") await moveLeg(tx, leg, "completed");
      if (step === "undo") await moveLeg(tx, leg, "confirmed");
    } else if (leg.status === "completed" && step === "undo") {
      await moveLeg(tx, leg, "picked_up");
    }
  });
}

/** Moves a ride to the driver's other trip. False when it has no room. */
export async function changeTrip(viewer: Viewer, legId: string): Promise<boolean> {
  const driver = await requireDriver(viewer);
  const sunday = await getThisSunday();
  return getDb().transaction(async (tx) => {
    const car = toCar(await lockCar(tx, sunday.id, driver.personId));
    const rides = await ridesInCar(tx, sunday.id, driver.personId);
    const ride = rides.find((each) => each.id === legId && each.status === "confirmed");
    if (!car || !ride) return false;
    const other = ride.tripNumber === 1 ? 2 : 1;
    const trip = freeSeats(car, rides, ride.direction).find((each) => each.trip === other);
    if (!trip || trip.free < ride.headcount) return false;
    await tx.update(rideLegs).set({ tripNumber: other }).where(eq(rideLegs.id, legId));
    return true;
  });
}
