/**
 * What drivers see, and how someone becomes one.
 *
 * This file decides which facts about a rider reach which driver (SPEC.md
 * 11.1). An open ride shows the address but never the name, phone or note.
 * Those appear only on rides already in the driver's own car.
 */
import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { requirePerson, type Viewer } from "./auth";
import { currentTime } from "./clock";
import { decryptText } from "./crypto";
import { getDb } from "./db";
import { isToday, requireDriver, ridesInCar, toCar, type AnswerResult } from "./matching";
import { addressLine, personFields, readAddress } from "./requests";
import {
  freeSeats,
  goesThatWay,
  howNear,
  mostFree,
  nearestFirst,
  openDirections,
  type Direction,
  type Distance,
  type LegStatus,
} from "./rides";
import {
  auditLog,
  availability,
  landmarks,
  people,
  rideLegs,
  rideRequests,
  services,
  type driverStatus,
} from "./schema";
import { getThisSunday, type Sunday } from "./sundays";
import type { DriverInput, FormState, PersonInput } from "./validation";
import { DIRECTION_NAMES, peopleText, waysInSentence } from "./wording";

export type DriverStatus = (typeof driverStatus.enumValues)[number];

// ---------------------------------------------------------------- Becoming a driver

/** Signs up a new person. A known phone number changes nothing and is not mentioned (11.6). */
export async function signUpNewDriver(person: PersonInput, input: DriverInput) {
  const now = currentTime();
  const [saved] = await getDb()
    .insert(people)
    .values({
      ...personFields(person),
      ...driverFields(input, now),
      consentedAt: now,
      lastActiveAt: now,
    })
    .returning({ id: people.id });
  if (!saved) throw new Error("The driver was not saved");
  await recordSignUp(saved.id);
  return saved.id;
}

/** Signs up someone this phone already knows, such as a rider. */
export async function signUpAsDriver(viewer: Viewer, input: DriverInput): Promise<void> {
  requirePerson(viewer);
  // Only from "none", so nobody can undo being declined or paused.
  const [saved] = await getDb()
    .update(people)
    .set(driverFields(input, currentTime()))
    .where(and(eq(people.id, viewer.personId), eq(people.driverStatus, "none")))
    .returning({ id: people.id });
  if (saved) await recordSignUp(saved.id);
}

const driverFields = (input: DriverInput, now: Date) => ({
  driverStatus: "pending" as const,
  usualSeats: input.seats,
  drivesFromLandmarkId: input.landmarkId,
  driverAgreedAt: now,
});

const recordSignUp = (personId: string) =>
  getDb().insert(auditLog).values({
    actorRole: "person",
    actorPersonId: personId,
    action: "driver_signed_up",
    targetType: "person",
    targetId: personId,
  });

// ---------------------------------------------------------------- Home page

/** Just enough for the home page. Says nothing about any rider. */
export async function getDriverSummary(viewer: Viewer) {
  requirePerson(viewer);
  const db = getDb();
  const sunday = await getThisSunday();
  const [person] = await db
    .select({ status: people.driverStatus })
    .from(people)
    .where(eq(people.id, viewer.personId));
  const [answer] = await db
    .select()
    .from(availability)
    .where(
      and(eq(availability.serviceId, sunday.id), eq(availability.personId, viewer.personId)),
    );
  const status = person?.status ?? "none";
  const canSee = status === "approved" && viewer.isLinked;
  const rides = canSee ? await ridesInCar(db, sunday.id, viewer.personId) : [];

  // Someone who both rides and drives sees what they did last time first.
  const [lastAnswer] = await db
    .select({ at: availability.updatedAt })
    .from(availability)
    .where(eq(availability.personId, viewer.personId))
    .orderBy(desc(availability.updatedAt))
    .limit(1);
  const [lastRequest] = await db
    .select({ at: rideRequests.createdAt })
    .from(rideRequests)
    .where(eq(rideRequests.personId, viewer.personId))
    .orderBy(desc(rideRequests.createdAt))
    .limit(1);
  return {
    status,
    isLinked: viewer.isLinked,
    answer: answer ? (answer.isAvailable ? ("yes" as const) : ("no" as const)) : null,
    ridesTaken: rides.filter((ride) => ride.status !== "offered").length,
    offers: new Set(
      rides.filter((ride) => ride.status === "offered").map((ride) => ride.requestId),
    ).size,
    hasRidden: lastRequest !== undefined,
    ridesFirst: Boolean(lastRequest && lastAnswer && lastRequest.at > lastAnswer.at),
  };
}

/** Where someone is on the way to driving, for the parts of /drive before any ride. */
export async function getDriverStatus(
  viewer: Viewer,
): Promise<{ status: DriverStatus; firstName: string; canDrive: boolean }> {
  requirePerson(viewer);
  const [person] = await getDb()
    .select({ status: people.driverStatus, firstName: people.firstName })
    .from(people)
    .where(eq(people.id, viewer.personId));
  return {
    status: person?.status ?? "none",
    firstName: person?.firstName ?? "",
    canDrive: person?.status === "approved" && viewer.isLinked,
  };
}

// ---------------------------------------------------------------- A driver's Sunday

/** Starting values for "Can you drive this Sunday?". */
export type DriverAnswers = {
  seats: number;
  landmarkId: string;
  direction: "both" | "to_church" | "from_church";
  twoTrips: boolean;
};

/** This Sunday's answer, or the last one, or what they said when signing up. */
export async function getAnswer(viewer: Viewer, driverId: string) {
  // Drivers read their own. The coordinator may read anyone's, to answer for them.
  if (viewer?.role !== "coordinator") {
    const driver = await requireDriver(viewer);
    if (driver.personId !== driverId) return null;
  }
  const db = getDb();
  const sunday = await getThisSunday();
  const [person] = await db.select().from(people).where(eq(people.id, driverId));
  const past = await db
    .select()
    .from(availability)
    .where(and(eq(availability.personId, driverId)))
    .orderBy(desc(availability.updatedAt));
  const current = past.find((row) => row.serviceId === sunday.id);
  const last = current?.seats ? current : past.find((row) => row.isAvailable);
  // A landmark hidden since then has to be chosen again.
  const active = new Set(
    (
      await db.select({ id: landmarks.id }).from(landmarks).where(eq(landmarks.isActive, true))
    ).map((row) => row.id),
  );
  const landmarkId = last?.landmarkId ?? person?.drivesFromLandmarkId ?? "";
  const answers: DriverAnswers = {
    seats: last?.seats ?? person?.usualSeats ?? 3,
    landmarkId: active.has(landmarkId) ? landmarkId : "",
    direction:
      !last || last.toChurch === last.fromChurch
        ? "both"
        : last.toChurch
          ? "to_church"
          : "from_church",
    twoTrips: last?.maxTrips === 2,
  };
  return {
    said: current ? (current.isAvailable ? ("yes" as const) : ("no" as const)) : null,
    answers,
  };
}

/** A ride the driver has not taken. Never add a name, phone or note here. */
export type OpenRide = {
  requestId: string;
  address: string;
  landmarkName: string | null;
  headcount: number;
  readyFrom: string | null;
  carSeat: "none" | "bringing" | "needed";
  adultTravelling: boolean;
  isFirstRide: boolean;
  directions: Direction[];
};
export type ListedRide = OpenRide & {
  distance: Distance;
  /** Directions the driver could take now. */
  fits: Direction[];
  /** Why none of them fits. */
  reason: string | null;
};
/** A ride in the driver's own car. */
export type DriverRide = {
  legId: string;
  requestId: string;
  direction: Direction;
  trip: number;
  status: LegStatus;
  name: string;
  firstName: string;
  phone: string;
  address: string;
  street: string;
  note: string;
  headcount: number;
  readyFrom: string | null;
  carSeat: "none" | "bringing" | "needed";
  adultTravelling: boolean;
  updatedAt: Date | null;
  isReady: boolean;
  isOnMyWay: boolean;
  hasOtherTrip: boolean;
};

const shortTime = (time: string | null) => time?.slice(0, 5) ?? null;
const toOpenRide = (
  request: typeof rideRequests.$inferSelect,
  landmarkName: string | null,
  directions: Direction[],
  isFirstRide: boolean,
): OpenRide => ({
  requestId: request.id,
  address: addressLine(readAddress(request.addressEncrypted, "request.address")),
  landmarkName,
  headcount: request.headcount,
  readyFrom: directions.includes("to_church") ? shortTime(request.readyFrom) : null,
  carSeat: request.carSeat,
  adultTravelling: request.adultTravelling,
  isFirstRide,
  directions,
});

/** Everything on a driver's page: offers, their own rides and rides they could take. */
export async function getDriverSunday(viewer: Viewer) {
  const driver = await requireDriver(viewer);
  const db = getDb();
  const sunday = await getThisSunday();
  const [answer] = await db
    .select()
    .from(availability)
    .where(
      and(eq(availability.serviceId, sunday.id), eq(availability.personId, driver.personId)),
    );
  const [self] = await db.select().from(people).where(eq(people.id, driver.personId));
  const car = toCar(answer);
  const inCar = await ridesInCar(db, sunday.id, driver.personId);

  const legs = await db
    .select({
      leg: rideLegs,
      request: rideRequests,
      landmarkName: landmarks.name,
      zone: landmarks.zone,
    })
    .from(rideLegs)
    .innerJoin(rideRequests, eq(rideRequests.id, rideLegs.requestId))
    .leftJoin(landmarks, eq(landmarks.id, rideRequests.landmarkId))
    .where(
      and(
        eq(rideLegs.serviceId, sunday.id),
        or(
          eq(rideLegs.driverId, driver.personId),
          eq(rideLegs.lastDriverId, driver.personId),
          and(
            eq(rideLegs.status, "open"),
            isNull(rideRequests.cancelledAt),
            // These two are why "open" alone is not enough: nobody drives
            // themselves, and a child alone is never on this list (18.7).
            eq(rideRequests.adultTravelling, true),
            ne(rideRequests.personId, driver.personId),
          ),
        ),
      ),
    )
    .orderBy(asc(rideRequests.readyFrom), asc(rideRequests.createdAt), asc(rideLegs.direction));

  // ------------------------------ Rides in this driver's car
  const mine = legs.filter(
    ({ leg }) =>
      leg.driverId === driver.personId &&
      ["confirmed", "picked_up", "completed"].includes(leg.status),
  );
  const riders = mine.length
    ? await db
        .select()
        .from(people)
        .where(
          inArray(
            people.id,
            mine.map(({ request }) => request.personId),
          ),
        )
    : [];
  const rides: DriverRide[] = mine.map(({ leg, request }) => {
    const rider = riders.find((person) => person.id === request.personId);
    const place = readAddress(request.addressEncrypted, "request.address");
    const other = car
      ? freeSeats(car, inCar, leg.direction).find((each) => each.trip !== leg.tripNumber)
      : undefined;
    return {
      legId: leg.id,
      requestId: request.id,
      direction: leg.direction,
      trip: leg.tripNumber ?? 1,
      status: leg.status,
      name: [rider?.firstName, rider?.lastName].filter(Boolean).join(" "),
      firstName: rider?.firstName ?? "",
      phone: rider?.phoneEncrypted ? decryptText(rider.phoneEncrypted, "person.phone") : "",
      address: addressLine(place),
      street: place.address,
      note: request.noteEncrypted ? decryptText(request.noteEncrypted, "request.note") : "",
      headcount: request.headcount,
      readyFrom: shortTime(request.readyFrom),
      carSeat: request.carSeat,
      adultTravelling: request.adultTravelling,
      updatedAt: leg.detailsChangedAt,
      isReady: leg.riderReadyAt !== null,
      isOnMyWay: leg.onMyWayAt !== null,
      hasOtherTrip: (other?.free ?? 0) >= request.headcount,
    };
  });

  // Rides that left the car through no choice of the driver's. No names.
  const lost = legs.filter(({ leg }) =>
    leg.status === "cancelled"
      ? leg.driverId === driver.personId && leg.confirmedAt !== null
      : leg.status === "held" &&
        leg.lastDriverId === driver.personId &&
        !leg.releasedAt &&
        !leg.offerDeclinedAt &&
        !leg.driverId &&
        leg.detailsChangedAt !== null,
  );

  // ------------------------------ Offers and open rides
  const newcomers = await firstTimers(
    legs.map(({ request }) => request.personId),
    sunday,
  );
  const group = (rows: typeof legs) => {
    const byRequest = new Map<string, typeof legs>();
    for (const row of rows) {
      byRequest.set(row.request.id, [...(byRequest.get(row.request.id) ?? []), row]);
    }
    return [...byRequest.values()].flatMap((same) => {
      const [first] = same;
      if (!first) return [];
      const directions = same.map(({ leg }) => leg.direction);
      const isNew = newcomers.has(first.request.personId);
      return {
        zone: first.zone,
        landmarkId: first.request.landmarkId,
        ride: toOpenRide(first.request, first.landmarkName, directions, isNew),
      };
    });
  };
  const offers = group(
    legs.filter(({ leg }) => leg.status === "offered" && leg.driverId === driver.personId),
  ).map(({ ride }) => ride);

  const possible = sunday.isCancelled ? [] : openDirections(sunday, currentTime());
  const from = answer?.landmarkId ?? self?.drivesFromLandmarkId ?? null;
  const [start] = from ? await db.select().from(landmarks).where(eq(landmarks.id, from)) : [];
  const base = { landmarkId: start?.id ?? null, zone: start?.zone ?? null };
  const open = group(
    legs.filter(
      ({ leg, request }) =>
        leg.status === "open" &&
        possible.includes(leg.direction) &&
        request.adultTravelling &&
        !request.cancelledAt &&
        request.personId !== driver.personId,
    ),
  ).map(({ ride, landmarkId, zone }): ListedRide => {
    const distance = howNear(base, { landmarkId, zone });
    // Without an answer yet, nothing is ruled out: taking one asks for seats.
    if (!car) return { ...ride, distance, fits: ride.directions, reason: null };
    const fits = ride.directions.filter((way) => mostFree(car, inCar, way) >= ride.headcount);
    return { ...ride, distance, fits, reason: fits.length ? null : whyNot(car, ride, inCar) };
  });
  open.sort(
    (a, b) =>
      Number(a.reason !== null) - Number(b.reason !== null) ||
      nearestFirst(a.distance, b.distance),
  );

  return {
    sunday,
    isToday: isToday(sunday.date),
    said: answer ? (answer.isAvailable ? ("yes" as const) : ("no" as const)) : null,
    car,
    /** People in the car, for drawing seats. */
    taken: inCar.map(({ direction, tripNumber, headcount }) => ({
      direction,
      trip: tripNumber,
      headcount,
    })),
    rides,
    offers,
    open,
    lost: lost.map(({ leg, landmarkName }) => ({
      id: leg.id,
      direction: leg.direction,
      landmarkName,
      isCancelled: leg.status === "cancelled",
    })),
  };
}

function whyNot(
  car: NonNullable<ReturnType<typeof toCar>>,
  ride: OpenRide,
  inCar: Awaited<ReturnType<typeof ridesInCar>>,
): string {
  const ways = ride.directions.filter((way) => goesThatWay(car, way));
  if (ways.length === 0) {
    return ride.directions.includes("to_church")
      ? "You’re not driving to church this Sunday"
      : "You’re not driving home this Sunday";
  }
  const has = Math.max(...ways.map((way) => mostFree(car, inCar, way)));
  return `Needs ${ride.headcount} ${ride.headcount === 1 ? "seat" : "seats"}, you have ${has}`;
}

/** Which of these people have never asked for a ride on an earlier Sunday. */
async function firstTimers(personIds: string[], sunday: Sunday): Promise<Set<string>> {
  if (personIds.length === 0) return new Set();
  const before = await getDb()
    .select({ personId: rideRequests.personId, total: count() })
    .from(rideRequests)
    .innerJoin(services, eq(services.id, rideRequests.serviceId))
    .where(
      and(
        inArray(rideRequests.personId, personIds),
        isNull(rideRequests.cancelledAt),
        lt(services.serviceDate, sunday.date),
      ),
    )
    .groupBy(rideRequests.personId);
  const known = new Set(before.map((row) => row.personId));
  return new Set(personIds.filter((id) => !known.has(id)));
}

/** The names behind "choose which rides to give back". Only rides in this person's own car. */
export async function nameRides(viewer: Viewer, driverId: string, legIds: string[]) {
  if (viewer?.role !== "coordinator") {
    const driver = await requireDriver(viewer);
    if (driver.personId !== driverId) return [];
  }
  if (legIds.length === 0) return [];
  const rows = await getDb()
    .select({
      legId: rideLegs.id,
      status: rideLegs.status,
      direction: rideLegs.direction,
      headcount: rideRequests.headcount,
      firstName: people.firstName,
      landmarkName: landmarks.name,
    })
    .from(rideLegs)
    .innerJoin(rideRequests, eq(rideRequests.id, rideLegs.requestId))
    .innerJoin(people, eq(people.id, rideRequests.personId))
    .leftJoin(landmarks, eq(landmarks.id, rideRequests.landmarkId))
    .where(
      and(
        inArray(rideLegs.id, legIds),
        eq(rideLegs.driverId, driverId),
        isNotNull(rideLegs.tripNumber),
      ),
    );
  return rows.map((row) => ({
    legId: row.legId,
    direction: row.direction,
    headcount: row.headcount,
    // An offer has not been accepted, so its rider has no name yet.
    who:
      row.status === "offered" && viewer?.role !== "coordinator"
        ? `Offered ride near ${row.landmarkName ?? "an unknown place"}`
        : (row.firstName ?? "Rider"),
  }));
}

/** Turns the result of saving an answer into something a form can show. Null means saved. */
export async function answerProblem(
  viewer: Viewer,
  driverId: string,
  result: AnswerResult,
  cancelling: Direction[] = [],
): Promise<FormState | null> {
  if (result.status === "saved") return null;
  if (result.status === "closed") return { message: "There are no rides this Sunday." };
  if (result.status === "in-car") {
    return { message: "More people than that are already in the car. Nothing has changed." };
  }
  if (result.status === "riding") {
    if (!result.hasStarted) return { cancelRide: result.directions };
    const who = viewer?.role === "person" ? "You" : "They";
    return {
      message: `${who} already had a ride ${waysInSentence(result.directions)} today. Nothing has changed.`,
    };
  }
  const names = await nameRides(
    viewer,
    driverId,
    result.rides.map((ride) => ride.legId),
  );
  return {
    release: names.map(({ legId, who, headcount, direction }) => ({
      id: legId,
      label: `${who}, ${peopleText(headcount)}, ${DIRECTION_NAMES[direction].toLowerCase()}`,
      must: result.rides.some((ride) => ride.legId === legId && ride.must),
    })),
    // They already ticked these, so keep them on the form.
    cancelRide: cancelling,
  };
}
