/**
 * What a rider sees: their own request, their usual answers and their details.
 *
 * Every function checks who is asking. This is also the only place where a
 * driver's name and number reach a rider, and only once that driver has agreed.
 */
import "server-only";
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import { NotAllowedError, requirePerson, type PersonViewer, type Viewer } from "./auth";
import { currentTime } from "./clock";
import { decryptText } from "./crypto";
import { getDb } from "./db";
import { isToday } from "./matching";
import {
  checkTiming,
  mayTouch,
  personFields,
  readAddress,
  requireSelfOrCoordinator,
  saveNewRequest,
} from "./requests";
import {
  choiceFor,
  DIRECTIONS,
  type Direction,
  type DirectionChoice,
  type LegStatus,
} from "./rides";
import { auditLog, landmarks, people, rideLegs, rideRequests, riderSkips } from "./schema";
import { getThisSunday, type Sunday } from "./sundays";
import { formatPhone, type PersonInput, type RideInput } from "./validation";

/** One direction of a rider's own request, ready to show. */
export type RiderLeg = {
  direction: Direction;
  status: LegStatus;
  driverBackedOut: boolean;
  /** The rider said so, on the day. */
  isReady: boolean;
  isDriverComing: boolean;
  /** Only once a driver has agreed. Never for an offer. */
  driver?: { firstName: string; phone: string };
};

export type RiderRequest = {
  id: string;
  isCancelled: boolean;
  hasStarted: boolean;
  headcount: number;
  readyFrom: string | null;
  legs: RiderLeg[];
};

/** A rider's request for this Sunday: the active one, or else the last cancelled one. */
export async function getMyRequest(
  viewer: Viewer,
  sunday: Sunday,
): Promise<RiderRequest | null> {
  requirePerson(viewer);
  const db = getDb();
  const requests = await db
    .select()
    .from(rideRequests)
    .where(
      and(
        eq(rideRequests.serviceId, sunday.id),
        eq(rideRequests.personId, viewer.personId),
        isNull(rideRequests.splitFromId),
      ),
    )
    .orderBy(desc(rideRequests.createdAt));
  const request = requests.find((row) => !row.cancelledAt) ?? requests[0];
  if (!request) return null;

  const rows = await db
    .select({
      leg: rideLegs,
      driverName: people.firstName,
      driverPhone: people.phoneEncrypted,
    })
    .from(rideLegs)
    .leftJoin(people, eq(people.id, rideLegs.driverId))
    .where(eq(rideLegs.requestId, request.id))
    .orderBy(asc(rideLegs.direction), desc(rideLegs.createdAt));

  const legs: RiderLeg[] = [];
  for (const direction of DIRECTIONS) {
    const all = rows.filter((row) => row.leg.direction === direction);
    // A cancelled ride home that was asked for again shows only the new one.
    const row = all.find((each) => each.leg.status !== "cancelled") ?? all[0];
    if (!row) continue;
    // The one place a driver's number reaches a rider. An offer does not
    // count, because that driver has not agreed yet (11.1).
    const hasAgreed = row.leg.status === "confirmed" || row.leg.status === "picked_up";
    legs.push({
      direction,
      status: row.leg.status,
      driverBackedOut:
        (row.leg.status === "open" || row.leg.status === "held") && row.leg.releasedAt !== null,
      isReady: row.leg.riderReadyAt !== null,
      isDriverComing: row.leg.onMyWayAt !== null,
      driver:
        hasAgreed && row.driverName && row.driverPhone
          ? { firstName: row.driverName, phone: decryptText(row.driverPhone, "person.phone") }
          : undefined,
    });
  }
  return {
    id: request.id,
    isCancelled: request.cancelledAt !== null,
    hasStarted: legs.some((leg) => leg.status === "picked_up" || leg.status === "completed"),
    headcount: request.headcount,
    readyFrom: request.readyFrom?.slice(0, 5) ?? null,
    legs,
  };
}

/** Answers to start the form with. */
export type RideAnswers = {
  landmarkId: string | null;
  address: string;
  unit: string;
  headcount: number;
  direction: DirectionChoice;
  readyFrom: string;
  carSeat: RideInput["carSeat"];
  adultTravelling: boolean;
  note: string;
};

/** The current answers on a request, or null if it is not theirs to see. */
export async function answersOf(
  viewer: Viewer,
  requestId: string,
): Promise<RideAnswers | null> {
  if (!viewer) throw new NotAllowedError();
  const [request] = await getDb()
    .select()
    .from(rideRequests)
    .where(eq(rideRequests.id, requestId));
  if (!request || !mayTouch(viewer, request)) return null;
  const legs = await getDb()
    .select({ direction: rideLegs.direction })
    .from(rideLegs)
    .where(and(eq(rideLegs.requestId, requestId), ne(rideLegs.status, "cancelled")));
  return {
    ...readAddress(request.addressEncrypted, "request.address"),
    landmarkId: request.landmarkId,
    headcount: request.headcount,
    direction: choiceFor(legs.map((leg) => leg.direction)) ?? "both",
    readyFrom: request.readyFrom?.slice(0, 5) ?? "",
    carSeat: request.carSeat,
    adultTravelling: request.adultTravelling,
    note: request.noteEncrypted ? decryptText(request.noteEncrypted, "request.note") : "",
  };
}

/** What someone usually asks for, from their last request. */
export async function usualAnswers(
  viewer: Viewer,
  personId: string,
): Promise<{
  answers: Partial<RideAnswers>;
  landmarkName: string | null;
  isComplete: boolean;
}> {
  requireSelfOrCoordinator(viewer, personId);
  const db = getDb();
  const [person] = await db
    .select({ person: people, landmarkName: landmarks.name, isActive: landmarks.isActive })
    .from(people)
    .leftJoin(landmarks, eq(landmarks.id, people.landmarkId))
    .where(eq(people.id, personId));
  const [last] = await db
    .select()
    .from(rideRequests)
    .where(eq(rideRequests.personId, personId))
    .orderBy(desc(rideRequests.createdAt))
    .limit(1);
  if (!person) return { answers: {}, landmarkName: null, isComplete: false };

  const { person: usual } = person;
  // A landmark that has been hidden since has to be chosen again.
  const landmarkStillExists = usual.landmarkId === null || person.isActive === true;
  return {
    answers: {
      ...readAddress(usual.addressEncrypted, "person.address"),
      landmarkId: landmarkStillExists && last ? usual.landmarkId : undefined,
      headcount: usual.usualHeadcount ?? undefined,
      direction: usual.usualDirection ?? undefined,
      readyFrom: last?.readyFrom?.slice(0, 5) ?? undefined,
      carSeat: last?.carSeat,
      adultTravelling: last?.adultTravelling,
      // Notes are about one Sunday, so they are never carried over.
    },
    landmarkName: person.landmarkName,
    isComplete:
      Boolean(last && usual.addressEncrypted && usual.usualHeadcount && usual.usualDirection) &&
      landmarkStillExists,
  };
}

/** The usual request, if it can be made in one tap for this Sunday. */
async function usualRide(viewer: PersonViewer, sunday: Sunday) {
  const { answers, landmarkName, isComplete } = await usualAnswers(viewer, viewer.personId);
  if (!isComplete) return null;
  const input: RideInput = {
    landmarkId: answers.landmarkId ?? null,
    address: answers.address ?? "",
    unit: answers.unit ?? "",
    headcount: answers.headcount ?? 1,
    direction: answers.direction ?? "both",
    readyFrom: answers.readyFrom ?? "",
    carSeat: answers.carSeat ?? "none",
    adultTravelling: answers.adultTravelling ?? false,
    note: "",
  };
  // Times differ between Sundays. If the usual one does not fit, they choose.
  if (Object.keys(checkTiming(input, sunday, currentTime())).length > 0) return null;
  return { input, landmarkName };
}

/** What the home page needs for someone it knows. */
export async function getRiderHome(viewer: Viewer, sunday: Sunday) {
  requirePerson(viewer);
  const db = getDb();
  const [person] = await db
    .select({ firstName: people.firstName })
    .from(people)
    .where(eq(people.id, viewer.personId));
  const [skip] = await db
    .select({ id: riderSkips.id })
    .from(riderSkips)
    .where(and(eq(riderSkips.personId, viewer.personId), eq(riderSkips.serviceId, sunday.id)));
  const request = await getMyRequest(viewer, sunday);
  const usual = await usualRide(viewer, sunday);
  return {
    firstName: person?.firstName ?? "",
    request: request && !request.isCancelled ? request : null,
    skipped: skip !== undefined,
    usual: usual && {
      headcount: usual.input.headcount,
      direction: usual.input.direction,
      adultTravelling: usual.input.adultTravelling,
      readyFrom: usual.input.direction === "from_church" ? null : usual.input.readyFrom,
      landmarkName: usual.landmarkName,
    },
  };
}

/** "Yes, same as usual". False means it no longer fits, so they need the form. */
export async function repeatUsualRide(viewer: Viewer): Promise<boolean> {
  requirePerson(viewer);
  const sunday = await getThisSunday();
  const usual = await usualRide(viewer, sunday);
  if (!usual) return false;
  const result = await saveNewRequest(viewer, viewer.personId, sunday, usual.input);
  return result.status === "saved";
}

/** "I'm ready", on the day, for a ride that has a driver. Tells the driver, and changes nothing else. */
export async function sayReady(viewer: Viewer, direction: Direction): Promise<void> {
  requirePerson(viewer);
  const sunday = await getThisSunday();
  if (!isToday(sunday.date)) return;
  const request = await getMyRequest(viewer, sunday);
  if (!request || request.isCancelled) return;
  await getDb()
    .update(rideLegs)
    .set({ riderReadyAt: currentTime() })
    .where(
      and(
        eq(rideLegs.requestId, request.id),
        eq(rideLegs.direction, direction),
        eq(rideLegs.status, "confirmed"),
        // A second tap keeps the first time, so the driver is told only once.
        isNull(rideLegs.riderReadyAt),
      ),
    );
}

/** "Not this week". */
export async function skipThisSunday(viewer: Viewer): Promise<void> {
  requirePerson(viewer);
  const sunday = await getThisSunday();
  await getDb()
    .insert(riderSkips)
    .values({ serviceId: sunday.id, personId: viewer.personId })
    .onConflictDoNothing();
}

/** A rider's own name and number, for the "My details" page. */
export async function getMyDetails(viewer: Viewer) {
  requirePerson(viewer);
  const [person] = await getDb().select().from(people).where(eq(people.id, viewer.personId));
  return {
    firstName: person?.firstName ?? "",
    lastName: person?.lastName ?? "",
    phone: person?.phoneEncrypted
      ? formatPhone(decryptText(person.phoneEncrypted, "person.phone"))
      : "",
    hasConsented: person?.consentedAt != null,
  };
}

export async function saveMyDetails(viewer: Viewer, person: PersonInput): Promise<void> {
  requirePerson(viewer);
  await getDb().update(people).set(personFields(person)).where(eq(people.id, viewer.personId));
  await getDb().insert(auditLog).values({
    actorRole: "person",
    actorPersonId: viewer.personId,
    action: "details_changed",
    targetType: "person",
    targetId: viewer.personId,
  });
}

export async function saveConsent(viewer: Viewer): Promise<void> {
  requirePerson(viewer);
  await getDb()
    .update(people)
    .set({ consentedAt: currentTime() })
    .where(and(eq(people.id, viewer.personId), isNull(people.consentedAt)));
}
