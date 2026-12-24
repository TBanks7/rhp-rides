/**
 * Sundays: their times, notices and cancellations.
 *
 * A Sunday's row is created from the default times when someone first needs
 * it, so the app never depends on a scheduled job.
 */
import "server-only";
import { and, count, eq, isNull, notInArray, or, sql } from "drizzle-orm";
import { NotAllowedError, requireCoordinator, type Viewer } from "./auth";
import { currentTime } from "./clock";
import { decryptText } from "./crypto";
import { addDays, currentSunday, cutoffMoment, torontoTime, weekday } from "./dates";
import { getDb } from "./db";
import type { SundayTimes } from "./rides";
import { appSettings, auditLog, people, rideLegs, rideRequests, services } from "./schema";
import { formatPhone, type DefaultTimes, type SundayInput } from "./validation";

export type Sunday = SundayTimes & {
  id: string;
  serviceTime: string;
  notice: string | null;
};

/** Postgres gives "09:00:00" and the app uses "09:00". */
const short = (time: string) => time.slice(0, 5);

function toSunday(row: typeof services.$inferSelect): Sunday {
  return {
    id: row.id,
    date: row.serviceDate,
    serviceTime: short(row.serviceTime),
    pickupStart: short(row.pickupStart),
    pickupEnd: short(row.pickupEnd),
    cutoffAt: row.cutoffAt,
    notice: row.notice,
    isCancelled: row.isCancelled,
  };
}

async function readDefaults(): Promise<DefaultTimes> {
  const db = getDb();
  await db.insert(appSettings).values({}).onConflictDoNothing();
  const [row] = await db.select().from(appSettings);
  if (!row) throw new Error("The default times are missing");
  return {
    serviceTime: short(row.serviceTime),
    pickupStart: short(row.pickupStart),
    pickupEnd: short(row.pickupEnd),
    cutoffTime: short(row.cutoffTime),
  };
}

/** The Sunday on this date, created if needed. */
async function ensureSunday(date: string): Promise<Sunday> {
  const db = getDb();
  const find = () => db.select().from(services).where(eq(services.serviceDate, date));
  const [existing] = await find();
  if (existing) return toSunday(existing);

  const { cutoffTime, ...times } = await readDefaults();
  // If two people arrive together, the unique date lets one row in and the
  // other visitor simply reads it.
  await db
    .insert(services)
    .values({ serviceDate: date, ...times, cutoffAt: cutoffMoment(date, cutoffTime) })
    .onConflictDoNothing();
  const [created] = await find();
  if (!created) throw new Error("The Sunday was not created");
  return toSunday(created);
}

/** Makes next week's Sunday ready too. Only the scheduled job calls this. */
export const prepareNextSunday = () => ensureSunday(addDays(currentSunday(currentTime()), 7));

/** The Sunday the app is about. Open to everyone: it holds nothing personal. */
export function getThisSunday(): Promise<Sunday> {
  return ensureSunday(currentSunday(currentTime()));
}

/** How far ahead the coordinator can plan. */
const WEEKS_AHEAD = 4;

/** True for a real Sunday that is past, current or within the planning weeks. */
function canView(date: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) return false;
  return weekday(date) === 0 && date <= lastPlannedSunday();
}

const lastPlannedSunday = () => addDays(currentSunday(currentTime()), 7 * (WEEKS_AHEAD - 1));

/** Any Sunday, for the board. Past ones only if they exist. */
export async function getSundayForBoard(
  viewer: Viewer,
  date: string | undefined,
): Promise<{ sunday: Sunday; previous?: string; next?: string } | null> {
  requireCoordinator(viewer);
  const current = currentSunday(currentTime());
  const chosen = date ?? current;
  if (!canView(chosen)) return null;

  const [existing] = await getDb()
    .select()
    .from(services)
    .where(eq(services.serviceDate, chosen));
  if (!existing && chosen < current) return null;
  const sunday = existing ? toSunday(existing) : await ensureSunday(chosen);

  const [before] = await getDb()
    .select({ date: sql<string | null>`max(${services.serviceDate})::text` })
    .from(services)
    .where(sql`${services.serviceDate} < ${chosen}`);
  const next = addDays(chosen, 7);
  return {
    sunday,
    previous: before?.date ?? undefined,
    next: canView(next) ? next : undefined,
  };
}

/** The coming Sundays and the defaults, for the settings page. */
export async function getSettings(viewer: Viewer) {
  requireCoordinator(viewer);
  const first = currentSunday(currentTime());
  const sundays = [];
  for (let week = 0; week < WEEKS_AHEAD; week++) {
    const sunday = await ensureSunday(addDays(first, week * 7));
    sundays.push({ ...sunday, cutoffTime: torontoTime(sunday.cutoffAt) });
  }
  return { sundays, defaults: await readDefaults() };
}

/** Changes the times given to Sundays that do not exist yet. */
export async function saveDefaultTimes(viewer: Viewer, times: DefaultTimes) {
  requireCoordinator(viewer);
  await readDefaults();
  await getDb().update(appSettings).set(times);
  await getDb().insert(auditLog).values({
    actorRole: "coordinator",
    action: "default_times_changed",
    targetType: "settings",
  });
}

export type SaveSundayResult = { saved: true } | { saved: false; warning: string };

const plural = (total: number, one: string, many: string) =>
  `${total} ${total === 1 ? one : many}`;

/**
 * Saves one Sunday. If that would cancel rides or leave ready times outside
 * the new pickup window, nothing is saved until the coordinator confirms.
 */
export async function saveSunday(
  viewer: Viewer,
  id: string,
  input: SundayInput,
  confirmed: boolean,
): Promise<SaveSundayResult> {
  requireCoordinator(viewer);
  return getDb().transaction(async (tx) => {
    // New requests hold a shared lock on this row (lib/requests.ts), so none
    // can slip in while the Sunday is being cancelled.
    const [service] = await tx.select().from(services).where(eq(services.id, id)).for("update");
    // Past Sundays are a record of what happened.
    if (!service || service.serviceDate < currentSunday(currentTime())) {
      throw new NotAllowedError();
    }

    const active = and(eq(rideRequests.serviceId, id), isNull(rideRequests.cancelledAt));
    const isCancelling = input.isCancelled && !service.isCancelled;

    if (!confirmed) {
      if (isCancelling) {
        const [found] = await tx.select({ total: count() }).from(rideRequests).where(active);
        if (found?.total) {
          return {
            saved: false,
            warning: `This cancels ${plural(found.total, "request", "requests")}. The board will list who to tell.`,
          };
        }
      } else if (!input.isCancelled) {
        const [found] = await tx
          .select({ total: count() })
          .from(rideRequests)
          .where(
            and(
              active,
              or(
                sql`${rideRequests.readyFrom} < ${input.pickupStart}::time`,
                sql`${rideRequests.readyFrom} > ${input.pickupEnd}::time`,
              ),
            ),
          );
        if (found?.total) {
          return {
            saved: false,
            warning: `${plural(found.total, "person has", "people have")} a ready time outside the new pickup window. Their times will not change, so please tell them.`,
          };
        }
      }
    }

    const now = currentTime();
    const { cutoffTime, notice, isCancelled, ...times } = input;
    const hasNewTimes =
      times.serviceTime !== short(service.serviceTime) ||
      times.pickupStart !== short(service.pickupStart) ||
      times.pickupEnd !== short(service.pickupEnd);
    await tx
      .update(services)
      .set({
        ...times,
        notice: notice || null,
        cutoffAt: cutoffMoment(service.serviceDate, cutoffTime),
        isCancelled,
        ...(hasNewTimes && { timesChangedAt: now }),
        cancelledAt: isCancelling ? now : isCancelled ? service.cancelledAt : null,
      })
      .where(eq(services.id, id));

    if (isCancelling) {
      await tx
        .update(rideLegs)
        .set({ status: "cancelled" })
        .where(
          and(
            eq(rideLegs.serviceId, id),
            // People already in a car are not affected.
            notInArray(rideLegs.status, ["picked_up", "completed", "cancelled"]),
          ),
        );
      await tx.update(rideRequests).set({ cancelledAt: now }).where(active);
    }
    await tx.insert(auditLog).values({
      actorRole: "coordinator",
      action: isCancelling ? "sunday_cancelled" : "sunday_changed",
      targetType: "service",
      targetId: id,
    });
    return { saved: true };
  });
}

/** Everyone whose ride went when this Sunday was cancelled, so they can be told. */
export async function peopleToTell(viewer: Viewer, serviceId: string) {
  requireCoordinator(viewer);
  const rows = await getDb()
    .select({
      requestId: rideRequests.id,
      firstName: people.firstName,
      lastName: people.lastName,
      phone: people.phoneEncrypted,
    })
    .from(rideRequests)
    .innerJoin(
      services,
      and(
        eq(services.id, rideRequests.serviceId),
        // Same moment means same cause. Riders who cancelled themselves know.
        eq(services.cancelledAt, rideRequests.cancelledAt),
      ),
    )
    .innerJoin(people, eq(people.id, rideRequests.personId))
    .where(and(eq(services.id, serviceId), isNull(people.erasedAt)))
    .orderBy(people.firstName);
  return rows.map((row) => {
    const phone = row.phone ? decryptText(row.phone, "person.phone") : "";
    return {
      requestId: row.requestId,
      name: `${row.firstName} ${row.lastName}`,
      phone,
      shownPhone: formatPhone(phone),
    };
  });
}
