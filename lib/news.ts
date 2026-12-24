/**
 * Telling people what changed.
 *
 * After any change to a ride, sendNews reads how this Sunday stands, asks
 * lib/notices.ts who has not heard yet, and sends that. It runs after the
 * response, so a slow or failed notification can never undo or block a ride.
 *
 * What is about to be sent is written to notification_log first. Two runs at
 * once, or a scheduled job that runs twice, therefore cannot tell anyone twice.
 */
import "server-only";
import { and, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { after } from "next/server";
import { currentTime } from "./clock";
import { getDb } from "./db";
import { toCar } from "./matching";
import {
  COORDINATOR,
  planNews,
  planReminders,
  type NewsRide,
  type Notice,
  type Regular,
  type SundayNews,
} from "./notices";
import { deliver } from "./push";
import type { Transaction } from "./requests";
import {
  availability,
  landmarks,
  notificationLog,
  notificationPreferences,
  people,
  rideLegs,
  rideRequests,
  riderSkips,
  services,
} from "./schema";
import { getThisSunday, prepareNextSunday } from "./sundays";

const DAY = 24 * 60 * 60 * 1000;
const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY);

/** Any number, as long as it is always this one. It names the lock below. */
const NEWS_LOCK = 9_301;

/**
 * Sends news once the response is on its way. Call it in every action that
 * changes a ride, a driver or a Sunday, and before any redirect.
 */
export function sendNewsLater(): void {
  after(sendNews);
}

/** Never throws. If it fails, the next change or the morning run tries again. */
export async function sendNews(): Promise<void> {
  try {
    await deliver(await claim((tx, serviceId) => readAndPlan(tx, serviceId)));
  } catch {
    // Nothing is logged, because a database error can hold personal details.
  }
}

/** The scheduled job, morning and evening. Safe to run twice. */
export async function runDailyJob(): Promise<void> {
  await prepareNextSunday();
  await deliver(
    await claim(async (tx, serviceId) => {
      const news = await readNews(tx, serviceId);
      const { send, settled } = planNews(news);
      const reminders = planReminders(news, await readRegulars(tx, serviceId));
      return { send: [...send, ...reminders], settled };
    }),
  );
}

async function readAndPlan(tx: Transaction, serviceId: string) {
  return planNews(await readNews(tx, serviceId));
}

/** Decides what to send and records it, one run at a time. */
async function claim(
  plan: (tx: Transaction, serviceId: string) => Promise<{ send: Notice[]; settled: string[] }>,
): Promise<Notice[]> {
  const { id: serviceId } = await getThisSunday();
  return getDb().transaction(async (tx) => {
    // A second run waits here, then sees what the first one recorded.
    await tx.execute(sql`select pg_advisory_xact_lock(${NEWS_LOCK})`);
    const { send, settled } = await plan(tx, serviceId);
    const now = currentTime();
    const rows = [
      ...send.flatMap(({ to, kind, keys }) =>
        keys.map((uniqueKey) => ({
          personId: to === COORDINATOR ? null : to,
          kind: kind as string,
          uniqueKey,
          createdAt: now,
        })),
      ),
      ...settled.map((uniqueKey) => ({
        personId: null,
        kind: "announced",
        uniqueKey,
        createdAt: now,
      })),
    ];
    if (rows.length > 0) {
      await tx.insert(notificationLog).values(rows).onConflictDoNothing();
    }
    return send;
  });
}

// ---------------------------------------------------------------- Reading how things stand

async function readNews(tx: Transaction, serviceId: string): Promise<SundayNews> {
  const now = currentTime();
  const [service] = await tx.select().from(services).where(eq(services.id, serviceId));
  if (!service) throw new Error("This Sunday is missing");

  const legs = await tx
    .select({ leg: rideLegs, request: rideRequests, place: landmarks })
    .from(rideLegs)
    .innerJoin(rideRequests, eq(rideRequests.id, rideLegs.requestId))
    .leftJoin(landmarks, eq(landmarks.id, rideRequests.landmarkId))
    .where(eq(rideLegs.serviceId, serviceId));
  const rides = legs.map(({ leg, request, place }): NewsRide => ({
    id: leg.id,
    requestId: request.id,
    riderId: request.personId,
    direction: leg.direction,
    status: leg.status,
    tripNumber: leg.tripNumber,
    driverId: leg.driverId,
    lastDriverId: leg.lastDriverId,
    headcount: request.headcount,
    zone: place?.zone ?? null,
    landmarkName: place?.name ?? null,
    adultTravelling: request.adultTravelling,
    addedByCoordinator: request.source === "coordinator",
    byCoordinator: leg.byCoordinator,
    requestedAt: request.createdAt,
    requestCancelledAt: request.cancelledAt,
    confirmedAt: leg.confirmedAt,
    offeredAt: leg.offeredAt,
    offerDeclinedAt: leg.offerDeclinedAt,
    releasedAt: leg.releasedAt,
    detailsChangedAt: leg.detailsChangedAt,
    riderReadyAt: leg.riderReadyAt,
    onMyWayAt: leg.onMyWayAt,
  }));

  const lastNotices = await tx
    .select({
      personId: notificationLog.personId,
      at: sql<string>`max(${notificationLog.createdAt})`,
    })
    .from(notificationLog)
    .where(and(eq(notificationLog.kind, "open-rides"), isNotNull(notificationLog.personId)))
    .groupBy(notificationLog.personId);
  const answers = await tx
    .select({ answer: availability, zone: landmarks.zone, choices: notificationPreferences })
    .from(availability)
    .innerJoin(people, eq(people.id, availability.personId))
    .leftJoin(landmarks, eq(landmarks.id, availability.landmarkId))
    .leftJoin(notificationPreferences, eq(notificationPreferences.personId, people.id))
    .where(and(eq(availability.serviceId, serviceId), eq(people.driverStatus, "approved")));
  const drivers = answers.map(({ answer, zone, choices }) => {
    const last = lastNotices.find((row) => row.personId === answer.personId)?.at;
    return {
      id: answer.personId,
      car: toCar(answer),
      zone,
      answeredAt: answer.updatedAt,
      wantsOpenRides: choices?.openRides ?? true,
      lastOpenNotice: last ? new Date(last) : null,
    };
  });

  const newcomers = await tx
    .select({
      id: people.id,
      status: people.driverStatus,
      agreedAt: people.driverAgreedAt,
      approvedAt: people.approvedAt,
    })
    .from(people)
    .where(and(inArray(people.driverStatus, ["pending", "approved"]), isNull(people.erasedAt)));
  // Rides belong to one week, and nothing else here is older than that.
  const recent = await tx
    .select({ key: notificationLog.uniqueKey })
    .from(notificationLog)
    .where(gt(notificationLog.createdAt, daysBefore(now, 60)));

  return {
    now,
    sunday: {
      id: service.id,
      date: service.serviceDate,
      pickupStart: service.pickupStart.slice(0, 5),
      pickupEnd: service.pickupEnd.slice(0, 5),
      cutoffAt: service.cutoffAt,
      isCancelled: service.isCancelled,
      cancelledAt: service.cancelledAt,
      timesChangedAt: service.timesChangedAt,
    },
    rides,
    drivers,
    waiting: newcomers.flatMap(({ id, status, agreedAt }) =>
      status === "pending" && agreedAt && agreedAt > daysBefore(now, 30)
        ? { id, since: agreedAt }
        : [],
    ),
    approved: newcomers.flatMap(({ id, status, approvedAt }) =>
      status === "approved" && approvedAt && approvedAt > daysBefore(now, 2)
        ? { id, since: approvedAt }
        : [],
    ),
    told: new Set(recent.map((row) => row.key)),
  };
}

/** Everyone the evening reminders could go to, with what they have answered so far. */
async function readRegulars(tx: Transaction, serviceId: string): Promise<Regular[]> {
  const everyone = await tx
    .select({ person: people, choices: notificationPreferences })
    .from(people)
    .leftJoin(notificationPreferences, eq(notificationPreferences.personId, people.id))
    .where(isNull(people.erasedAt));
  const requests = await tx
    .select({
      personId: rideRequests.personId,
      serviceId: rideRequests.serviceId,
      cancelledAt: rideRequests.cancelledAt,
    })
    .from(rideRequests)
    .orderBy(desc(rideRequests.createdAt));
  const skips = await tx
    .select({ personId: riderSkips.personId })
    .from(riderSkips)
    .where(eq(riderSkips.serviceId, serviceId));
  const answers = await tx
    .select({ personId: availability.personId, isAvailable: availability.isAvailable })
    .from(availability)
    .where(eq(availability.serviceId, serviceId));

  return everyone.map(({ person, choices }) => {
    const own = requests.filter((request) => request.personId === person.id);
    const now = own.filter((request) => request.serviceId === serviceId);
    return {
      id: person.id,
      isDriver: person.driverStatus === "approved",
      isRider: own.length > 0,
      lastActiveAt: person.lastActiveAt,
      wantsReminder: choices?.weeklyReminder ?? true,
      wantsOpenRides: choices?.openRides ?? true,
      hasAnsweredRiding: now.length > 0 || skips.some((skip) => skip.personId === person.id),
      isRiding: now.some((request) => !request.cancelledAt),
      isDriving: answers.find((row) => row.personId === person.id)?.isAvailable ?? null,
    };
  });
}
