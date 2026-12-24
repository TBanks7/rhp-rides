/** People, for the coordinator: who drives, who rides, and their details. */
import "server-only";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { requireCoordinator, type Viewer } from "./auth";
import { decryptText } from "./crypto";
import { getDb } from "./db";
import { ridesInCar } from "./matching";
import { personFields } from "./requests";
import { auditLog, availability, landmarks, people, rideRequests } from "./schema";
import { getThisSunday } from "./sundays";
import { formatPhone, type PersonInput } from "./validation";
import { fullName } from "./wording";

/** Everyone, for the three lists. Names only, no phones or addresses. */
export async function getPeople(viewer: Viewer) {
  requireCoordinator(viewer);
  const db = getDb();
  const sunday = await getThisSunday();
  const rows = await db
    .select({ person: people, landmarkName: landmarks.name })
    .from(people)
    .leftJoin(landmarks, eq(landmarks.id, people.landmarkId))
    .where(isNull(people.erasedAt))
    .orderBy(asc(people.firstName), asc(people.lastName));
  const answers = await db
    .select({ personId: availability.personId, isAvailable: availability.isAvailable })
    .from(availability)
    .where(eq(availability.serviceId, sunday.id));
  const riders = new Set(
    (await db.selectDistinct({ id: rideRequests.personId }).from(rideRequests)).map(
      (row) => row.id,
    ),
  );
  return rows.map(({ person, landmarkName }) => {
    const answer = answers.find((row) => row.personId === person.id);
    return {
      id: person.id,
      name: fullName(person),
      landmarkName,
      status: person.driverStatus,
      isRider: person.driverStatus === "none" || riders.has(person.id),
      /** Null when they have not answered for this Sunday. */
      isDriving: answer?.isAvailable ?? null,
    };
  });
}

/** How many people are waiting to be approved, for the board. */
export async function countNewDrivers(viewer: Viewer): Promise<number> {
  requireCoordinator(viewer);
  const [row] = await getDb()
    .select({ total: count() })
    .from(people)
    .where(and(eq(people.driverStatus, "pending"), isNull(people.erasedAt)));
  return row?.total ?? 0;
}

/** Everything the coordinator needs about one person. */
export async function getPersonPage(viewer: Viewer, personId: string) {
  requireCoordinator(viewer);
  const db = getDb();
  const [person] = await db
    .select()
    .from(people)
    .where(and(eq(people.id, personId), isNull(people.erasedAt)));
  if (!person) return null;
  const sunday = await getThisSunday();
  const samePhone = person.phoneLookup
    ? await db
        .select()
        .from(people)
        .where(and(eq(people.phoneLookup, person.phoneLookup), isNull(people.erasedAt)))
    : [];
  const [request] = await db
    .select({ id: rideRequests.id })
    .from(rideRequests)
    .where(
      and(
        eq(rideRequests.personId, personId),
        eq(rideRequests.serviceId, sunday.id),
        isNull(rideRequests.cancelledAt),
      ),
    );
  const phone = person.phoneEncrypted ? decryptText(person.phoneEncrypted, "person.phone") : "";
  const status = person.driverStatus;
  return {
    id: person.id,
    name: fullName(person),
    firstName: person.firstName ?? "",
    lastName: person.lastName ?? "",
    phone,
    shownPhone: formatPhone(phone),
    status,
    /** Drivers start from one place and riders are picked up at another. */
    landmarkId: status === "none" ? person.landmarkId : person.drivesFromLandmarkId,
    usualSeats: person.usualSeats,
    hasAgreed: person.driverAgreedAt !== null,
    samePhoneAs: samePhone.filter((other) => other.id !== person.id).map(fullName),
    requestId: request?.id ?? null,
    ridesTaken: (await ridesInCar(db, sunday.id, person.id)).length,
  };
}

/** Corrects someone's name, number or landmark. */
export async function savePerson(
  viewer: Viewer,
  personId: string,
  { landmarkId, ...person }: PersonInput & { landmarkId: string | null },
): Promise<void> {
  requireCoordinator(viewer);
  await getDb().transaction(async (tx) => {
    const [known] = await tx
      .select({ status: people.driverStatus })
      .from(people)
      .where(and(eq(people.id, personId), isNull(people.erasedAt)))
      .for("no key update");
    if (!known) return;
    await tx
      .update(people)
      .set({
        ...personFields(person),
        ...(known.status === "none" ? { landmarkId } : { drivesFromLandmarkId: landmarkId }),
      })
      .where(eq(people.id, personId));
    await tx.insert(auditLog).values({
      actorRole: "coordinator",
      action: "details_changed",
      targetType: "person",
      targetId: personId,
    });
  });
}
