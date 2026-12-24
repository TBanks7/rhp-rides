/**
 * What the coordinator sees and does. Every function here refuses anyone else.
 */
import "server-only";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { requireCoordinator, type Viewer } from "./auth";
import { currentTime } from "./clock";
import { decryptText } from "./crypto";
import { currentSunday } from "./dates";
import { getDb } from "./db";
import { ridesInCar, toCar } from "./matching";
import {
  addressLine,
  cancelRides,
  changeRequest,
  moveLeg,
  readAddress,
  saveNewPersonAndRequest,
  saveNewRequest,
  type SaveResult,
} from "./requests";
import { answersOf, usualAnswers } from "./rider";
import {
  DIRECTIONS,
  freeSeats,
  howNear,
  mostFree,
  nearestFirst,
  settledStatus,
  type Direction,
  type LegStatus,
} from "./rides";
import {
  auditLog,
  availability,
  landmarks,
  legStatus,
  people,
  rideLegs,
  rideRequests,
  services,
} from "./schema";
import { getThisSunday, type Sunday } from "./sundays";
import { formatPhone, type PersonInput, type RideInput } from "./validation";
import { fullName } from "./wording";

export type BoardLeg = {
  direction: Direction;
  status: LegStatus;
  driverBackedOut: boolean;
  driverName: string | null;
  /** The last driver asked, if they said no. */
  declinedBy: string | null;
  /** Who had this ride before a change sent it back here. They need telling. */
  hadDriver: string | null;
};

/** One row of the board. No phone or address: those are on the request's own page. */
export type BoardRequest = {
  id: string;
  name: string;
  headcount: number;
  landmarkName: string | null;
  readyFrom: string | null;
  isLate: boolean;
  adultTravelling: boolean;
  needsCarSeat: boolean;
  addedByCoordinator: boolean;
  /** Other people with this phone number: a duplicate, or family. */
  samePhoneAs: string[];
  legs: BoardLeg[];
};

const drivers = alias(people, "drivers");
const lastDrivers = alias(people, "last_drivers");

/** Reads requests with their people and rides. Used by the board and the request page. */
async function readRequests(where: ReturnType<typeof and>, isPast = false) {
  const db = getDb();
  const rows = await db
    .select({ request: rideRequests, person: people, landmarkName: landmarks.name })
    .from(rideRequests)
    .innerJoin(people, eq(people.id, rideRequests.personId))
    .leftJoin(landmarks, eq(landmarks.id, rideRequests.landmarkId))
    .where(where)
    .orderBy(asc(people.firstName), asc(people.lastName));
  if (rows.length === 0) return [];

  const legs = await db
    .select({
      requestId: rideLegs.requestId,
      direction: rideLegs.direction,
      status: rideLegs.status,
      releasedAt: rideLegs.releasedAt,
      offerDeclinedAt: rideLegs.offerDeclinedAt,
      driverName: drivers.firstName,
      lastDriverName: lastDrivers.firstName,
    })
    .from(rideLegs)
    .leftJoin(drivers, eq(drivers.id, rideLegs.driverId))
    .leftJoin(lastDrivers, eq(lastDrivers.id, rideLegs.lastDriverId))
    .where(
      and(
        inArray(
          rideLegs.requestId,
          rows.map((row) => row.request.id),
        ),
        ne(rideLegs.status, "cancelled"),
      ),
    )
    .orderBy(asc(rideLegs.direction));

  const phones = rows.flatMap((row) => row.person.phoneLookup ?? []);
  const samePhone = phones.length
    ? await db
        .select({
          id: people.id,
          firstName: people.firstName,
          lastName: people.lastName,
          phoneLookup: people.phoneLookup,
        })
        .from(people)
        .where(and(inArray(people.phoneLookup, phones), isNull(people.erasedAt)))
    : [];

  return rows.map(({ request, person, landmarkName }) => ({
    request,
    person,
    shown: {
      id: request.id,
      name: fullName(person),
      headcount: request.headcount,
      landmarkName,
      readyFrom: request.readyFrom?.slice(0, 5) ?? null,
      isLate: request.isLate,
      adultTravelling: request.adultTravelling,
      needsCarSeat: request.carSeat === "needed",
      addedByCoordinator: request.source === "coordinator",
      samePhoneAs: samePhone
        .filter((other) => other.phoneLookup === person.phoneLookup && other.id !== person.id)
        .map(fullName),
      legs: legs
        .filter((leg) => leg.requestId === request.id)
        .map((leg) => {
          const isWaiting = leg.status === "open" || leg.status === "held";
          const isUntouched = !leg.releasedAt && !leg.offerDeclinedAt;
          return {
            direction: leg.direction,
            status: settledStatus(leg.status, isPast),
            driverBackedOut: isWaiting && leg.releasedAt !== null,
            driverName: leg.driverName,
            declinedBy: isWaiting && leg.offerDeclinedAt ? leg.lastDriverName : null,
            hadDriver: leg.status === "held" && isUntouched ? leg.lastDriverName : null,
          };
        }),
    } satisfies BoardRequest,
  }));
}

export async function getBoard(viewer: Viewer, sunday: Sunday): Promise<BoardRequest[]> {
  requireCoordinator(viewer);
  const rows = await readRequests(
    and(eq(rideRequests.serviceId, sunday.id), isNull(rideRequests.cancelledAt)),
    isPast(sunday.date),
  );
  return rows.map((row) => row.shown);
}

const isPast = (date: string) => date < currentSunday(currentTime());

// ---------------------------------------------------------------- Cars

/** One driver's car for a Sunday, with who is in it. */
export type BoardCar = {
  driverId: string;
  name: string;
  firstName: string;
  phone: string;
  landmarkName: string | null;
  seats: number;
  trips: {
    direction: Direction;
    trip: number;
    free: number;
    riders: { requestId: string; name: string; headcount: number; status: LegStatus }[];
  }[];
};

/** Every car on a Sunday, who has not answered yet, and seats against people for each way. */
export async function getCars(viewer: Viewer, sunday: Sunday) {
  requireCoordinator(viewer);
  const db = getDb();
  const answers = await db
    .select({ answer: availability, person: people, landmarkName: landmarks.name })
    .from(availability)
    .innerJoin(people, eq(people.id, availability.personId))
    .leftJoin(landmarks, eq(landmarks.id, availability.landmarkId))
    .where(eq(availability.serviceId, sunday.id))
    .orderBy(asc(people.firstName), asc(people.lastName));
  const rides = await db
    .select({ leg: rideLegs, request: rideRequests, rider: people })
    .from(rideLegs)
    .innerJoin(rideRequests, eq(rideRequests.id, rideLegs.requestId))
    .innerJoin(people, eq(people.id, rideRequests.personId))
    .where(and(eq(rideLegs.serviceId, sunday.id), inArray(rideLegs.status, NOT_CANCELLED)))
    .orderBy(asc(rideRequests.readyFrom), asc(people.firstName));

  const cars = answers.flatMap(({ answer, person, landmarkName }): BoardCar[] => {
    const car = toCar(answer);
    if (!car) return [];
    const inCar = rides.filter(({ leg }) => leg.driverId === person.id);
    // Someone paused since then still belongs on the Sundays they drove.
    if (person.driverStatus !== "approved" && inCar.length === 0) return [];
    const taken = inCar.map(({ leg, request }) => ({ ...leg, headcount: request.headcount }));
    return [
      {
        driverId: person.id,
        name: fullName(person),
        firstName: person.firstName ?? "",
        phone: person.phoneEncrypted ? decryptText(person.phoneEncrypted, "person.phone") : "",
        landmarkName,
        seats: car.seats,
        trips: DIRECTIONS.flatMap((direction) =>
          freeSeats(car, taken, direction).map(({ trip, free }) => ({
            direction,
            trip,
            free,
            riders: inCar
              .filter(({ leg }) => leg.direction === direction && leg.tripNumber === trip)
              .map(({ leg, request, rider }) => ({
                requestId: request.id,
                name: fullName(rider),
                headcount: request.headcount,
                status: settledStatus(leg.status, isPast(sunday.date)),
              })),
          })),
        ),
      },
    ];
  });

  const answered = new Set(answers.map(({ person }) => person.id));
  const approved = await db
    .select()
    .from(people)
    .where(eq(people.driverStatus, "approved"))
    .orderBy(asc(people.firstName), asc(people.lastName));
  return {
    cars,
    notAnswered: isPast(sunday.date)
      ? []
      : approved
          .filter((person) => !answered.has(person.id))
          .map((person) => ({ id: person.id, name: fullName(person) })),
    balance: DIRECTIONS.map((direction) => ({
      direction,
      seats: cars
        .flatMap((car) => car.trips.map((trip) => ({ ...trip, seats: car.seats })))
        .filter((trip) => trip.direction === direction)
        .reduce((total, trip) => total + trip.seats, 0),
      people: rides
        .filter(({ leg }) => leg.direction === direction)
        .reduce((total, { request }) => total + request.headcount, 0),
    })),
  };
}

const NOT_CANCELLED = legStatus.enumValues.filter((status) => status !== "cancelled");

/** Drivers with room for at least one direction that still needs one, nearest first. */
export async function findDrivers(viewer: Viewer, requestId: string) {
  requireCoordinator(viewer);
  const sunday = await editableSunday(requestId);
  if (!sunday || sunday.isCancelled) return [];
  const db = getDb();
  const [request] = await db
    .select({ request: rideRequests, zone: landmarks.zone })
    .from(rideRequests)
    .leftJoin(landmarks, eq(landmarks.id, rideRequests.landmarkId))
    .where(eq(rideRequests.id, requestId));
  if (!request) return [];
  const waiting = await db
    .select({ direction: rideLegs.direction })
    .from(rideLegs)
    .where(and(eq(rideLegs.requestId, requestId), inArray(rideLegs.status, ["open", "held"])))
    .orderBy(asc(rideLegs.direction));
  if (waiting.length === 0) return [];

  const answers = await db
    .select({ answer: availability, person: people, zone: landmarks.zone })
    .from(availability)
    .innerJoin(people, eq(people.id, availability.personId))
    .leftJoin(landmarks, eq(landmarks.id, availability.landmarkId))
    .where(and(eq(availability.serviceId, sunday.id), eq(people.driverStatus, "approved")))
    .orderBy(asc(people.firstName));
  const found = [];
  for (const { answer, person, zone } of answers) {
    const car = toCar(answer);
    if (!car || person.id === request.request.personId) continue;
    const inCar = await ridesInCar(db, sunday.id, person.id);
    const fits = waiting
      .map((leg) => leg.direction)
      .filter((way) => mostFree(car, inCar, way) >= request.request.headcount);
    if (fits.length === 0) continue;
    found.push({
      id: person.id,
      name: fullName(person),
      fits,
      distance: howNear(
        { landmarkId: answer.landmarkId, zone },
        { landmarkId: request.request.landmarkId, zone: request.zone },
      ),
    });
  }
  return found.sort(
    (a, b) => b.fits.length - a.fits.length || nearestFirst(a.distance, b.distance),
  );
}

/** Everything about one request, including the phone and address. */
export async function getRequest(viewer: Viewer, requestId: string) {
  requireCoordinator(viewer);
  const [row] = await readRequests(and(eq(rideRequests.id, requestId)));
  const answers = await answersOf(viewer, requestId);
  if (!row || !answers) return null;
  const phone = row.person.phoneEncrypted
    ? decryptText(row.person.phoneEncrypted, "person.phone")
    : "";
  const [service] = await getDb()
    .select({ date: services.serviceDate })
    .from(services)
    .where(eq(services.id, row.request.serviceId));
  const wasEarlier = isPast(service?.date ?? "");
  return {
    ...row.shown,
    legs: row.shown.legs.map((leg) => ({
      ...leg,
      status: settledStatus(leg.status, wasEarlier),
    })),
    driverPhones: await driverPhones(requestId),
    firstName: row.person.firstName ?? "",
    sundayDate: service?.date ?? "",
    isCancelled: row.request.cancelledAt !== null,
    phone,
    shownPhone: formatPhone(phone),
    fullAddress: addressLine(readAddress(row.request.addressEncrypted, "request.address")),
    answers,
  };
}

/** For telling a driver about an offer. */
async function driverPhones(requestId: string): Promise<Partial<Record<Direction, string>>> {
  const rows = await getDb()
    .select({ direction: rideLegs.direction, phone: people.phoneEncrypted })
    .from(rideLegs)
    .innerJoin(people, eq(people.id, rideLegs.driverId))
    .where(and(eq(rideLegs.requestId, requestId), ne(rideLegs.status, "cancelled")));
  return Object.fromEntries(
    rows.flatMap(({ direction, phone }) =>
      phone ? [[direction, decryptText(phone, "person.phone")]] : [],
    ),
  );
}

/** Finds the Sunday a request belongs to, but only while it can still be changed. */
async function editableSunday(requestId: string): Promise<Sunday | null> {
  const sunday = await getThisSunday();
  const [request] = await getDb()
    .select({ serviceId: rideRequests.serviceId })
    .from(rideRequests)
    .where(eq(rideRequests.id, requestId));
  return request?.serviceId === sunday.id ? sunday : null;
}

export async function changeAnyRequest(
  viewer: Viewer,
  requestId: string,
  input: RideInput,
): Promise<SaveResult> {
  requireCoordinator(viewer);
  const sunday = await editableSunday(requestId);
  if (!sunday) return { status: "not-found" };
  return changeRequest(viewer, requestId, sunday, input);
}

export async function cancelAnyRide(
  viewer: Viewer,
  requestId: string,
  which: Direction | "all",
): Promise<boolean> {
  requireCoordinator(viewer);
  return cancelRides(viewer, requestId, which);
}

/**
 * Lets drivers see a held ride: the coordinator has decided it is fine. Refused
 * when no adult is travelling, because then they choose one driver instead (18.7).
 */
export async function openToDrivers(viewer: Viewer, requestId: string): Promise<void> {
  requireCoordinator(viewer);
  await getDb().transaction(async (tx) => {
    const legs = await tx
      .select()
      .from(rideLegs)
      .where(and(eq(rideLegs.requestId, requestId), eq(rideLegs.status, "held")))
      .for("update");
    // Read after the lock, because the rider may just have changed this answer.
    const [request] = await tx
      .select({ adultTravelling: rideRequests.adultTravelling })
      .from(rideRequests)
      .where(eq(rideRequests.id, requestId));
    if (!request?.adultTravelling) return;
    for (const leg of legs) await moveLeg(tx, leg, "open", { offerDeclinedAt: null });
    if (legs.length > 0) {
      await tx.insert(auditLog).values({
        actorRole: "coordinator",
        action: "opened_to_drivers",
        targetType: "ride_request",
        targetId: requestId,
      });
    }
  });
}

// ---------------------------------------------------------------- Adding a request

/** Everyone the coordinator can add a request for. Names only. */
export async function listPeople(viewer: Viewer, sunday: Sunday) {
  requireCoordinator(viewer);
  const db = getDb();
  const rows = await db
    .select({
      id: people.id,
      firstName: people.firstName,
      lastName: people.lastName,
      landmarkName: landmarks.name,
    })
    .from(people)
    .leftJoin(landmarks, eq(landmarks.id, people.landmarkId))
    .where(isNull(people.erasedAt))
    .orderBy(asc(people.firstName), asc(people.lastName));
  const asked = await db
    .select({ personId: rideRequests.personId })
    .from(rideRequests)
    .where(and(eq(rideRequests.serviceId, sunday.id), isNull(rideRequests.cancelledAt)));
  const hasAsked = new Set(asked.map((row) => row.personId));
  return rows.map((row) => ({
    id: row.id,
    name: fullName(row),
    landmarkName: row.landmarkName,
    hasRequest: hasAsked.has(row.id),
  }));
}

/** One person's name and usual answers, to start the form with. */
export async function getPersonForRequest(viewer: Viewer, personId: string) {
  requireCoordinator(viewer);
  const [person] = await getDb()
    .select()
    .from(people)
    .where(and(eq(people.id, personId), isNull(people.erasedAt)));
  if (!person) return null;
  return { name: fullName(person), answers: (await usualAnswers(viewer, personId)).answers };
}

/** Adds a request for someone who phoned in, either known or new. */
export async function addRequest(
  viewer: Viewer,
  who: { personId: string } | { person: PersonInput },
  input: RideInput,
): Promise<SaveResult> {
  requireCoordinator(viewer);
  const sunday = await getThisSunday();
  if ("person" in who) return saveNewPersonAndRequest(viewer, who.person, sunday, input);
  if (!(await getPersonForRequest(viewer, who.personId))) return { status: "not-found" };
  return saveNewRequest(viewer, who.personId, sunday, input);
}
