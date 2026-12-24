/**
 * Limits on how often something can be tried, counted in the rate_limits table.
 *
 * Two kinds:
 * - tooMany: a ceiling per hour, for public forms. Generous, because a whole
 *   church can share one Wi-Fi address.
 * - Password tries: each wrong one makes the next wait longer. It is never a
 *   lockout, so nobody can lock the coordinator out on a Sunday.
 */
import "server-only";
import { and, eq, lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { currentTime } from "./clock";
import { attemptKey } from "./crypto";
import { getDb } from "./db";
import { rateLimits } from "./schema";

const HOUR = 60 * 60 * 1000;

/**
 * Where a request came from. Only Vercel's own header is trusted, because
 * anywhere else the sender could write whatever they like in it.
 */
export async function connectionAddress(): Promise<string> {
  if (!process.env.VERCEL) return "local";
  return shortAddress((await headers()).get("x-real-ip") ?? "unknown");
}

/**
 * One home or phone owns a whole block of IPv6 addresses and could use a new
 * one for each try, so only the first half, which names the block, counts.
 */
export function shortAddress(address: string): string {
  if (!address.includes(":")) return address;
  const [beforeGap = ""] = address.toLowerCase().split("::");
  return beforeGap.split(":").slice(0, 4).join(":");
}

/** Counts one try, and says whether it went over the hourly limit. */
export async function tooMany(
  kind: string,
  source: string,
  hourlyLimit: number,
): Promise<boolean> {
  const now = currentTime();
  const windowStart = new Date(Math.floor(now.getTime() / HOUR) * HOUR);
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ keyHash: attemptKey(kind, source), windowStart, lastAttemptAt: now })
    .onConflictDoUpdate({
      target: [rateLimits.keyHash, rateLimits.windowStart],
      // Adding inside the database counts correctly when many arrive at once.
      set: { count: sql`${rateLimits.count} + 1`, lastAttemptAt: now },
    })
    .returning({ count: rateLimits.count });
  // The first try of each hour is a good moment to clear out old rows.
  if (row?.count === 1) await clearOldAttempts(now);
  return (row?.count ?? 0) > hourlyLimit;
}

async function clearOldAttempts(now: Date) {
  const dayAgo = new Date(now.getTime() - 24 * HOUR);
  await getDb().delete(rateLimits).where(lt(rateLimits.lastAttemptAt, dayAgo));
}

/** Seconds to wait after this many wrong passwords from one connection. */
export function passwordDelay(wrongTries: number): number {
  if (wrongTries < 5) return 0;
  return [10, 30, 60, 120][wrongTries - 5] ?? 300;
}

/** After this many wrong passwords from everywhere together, everyone who has got it wrong slows down. */
const OVERALL_LIMIT = 20;
const OVERALL_DELAY = 30;

// Password tries are not grouped by clock hour, or the count would drop to
// zero on the hour. They share one fixed start and fade after a quiet hour.
const NO_WINDOW = new Date(0);

const passwordRow = (source: string) =>
  and(
    eq(rateLimits.keyHash, attemptKey("password", source)),
    eq(rateLimits.windowStart, NO_WINDOW),
  );

/**
 * Call before checking a password. Returns the seconds still to wait, or 0
 * when this try may go ahead.
 *
 * The try is counted here, before the slow password check, so that a hundred
 * guesses sent at the same moment cannot all slip through.
 */
export async function startPasswordTry(source: string): Promise<number> {
  const now = currentTime();
  return getDb().transaction(async (tx) => {
    // Always this order (own row, then the shared one) to avoid deadlocks.
    const rows = [];
    for (const which of [source, "everyone"]) {
      await tx
        .insert(rateLimits)
        .values({
          keyHash: attemptKey("password", which),
          windowStart: NO_WINDOW,
          count: 0,
          lastAttemptAt: now,
        })
        .onConflictDoNothing();
      const [row] = await tx.select().from(rateLimits).where(passwordRow(which)).for("update");
      if (!row) throw new Error("The attempt was not recorded");
      const isOld = now.getTime() - row.lastAttemptAt.getTime() > HOUR;
      rows.push({ count: isOld ? 0 : row.count, lastAttemptAt: row.lastAttemptAt });
    }
    const [own, everyone] = rows as [(typeof rows)[number], (typeof rows)[number]];

    let delay = passwordDelay(own.count);
    // Only people who have already got it wrong. The coordinator typing the
    // right password first time never waits, even during an attack.
    if (own.count > 0 && everyone.count > OVERALL_LIMIT) delay = Math.max(delay, OVERALL_DELAY);

    const waited = (now.getTime() - own.lastAttemptAt.getTime()) / 1000;
    if (waited < delay) return Math.ceil(delay - waited);

    for (const [which, count] of [
      [source, own.count + 1],
      ["everyone", everyone.count + 1],
    ] as const) {
      await tx.update(rateLimits).set({ count, lastAttemptAt: now }).where(passwordRow(which));
    }
    return 0;
  });
}

/** Call after a correct password, so that it does not count as a wrong one. */
export async function passwordWasRight(source: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    await tx.delete(rateLimits).where(passwordRow(source));
    await tx
      .update(rateLimits)
      .set({ count: sql`greatest(${rateLimits.count} - 1, 0)` })
      .where(passwordRow("everyone"));
  });
}
