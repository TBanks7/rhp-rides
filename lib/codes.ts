/**
 * Six-digit codes, for signing in to the Home Screen app on an iPhone.
 *
 * That app keeps its own data, so it may not know who is using it. A phone that
 * is already signed in shows a code, and the new app takes it (SPEC.md 9.2).
 *
 * Six digits can be guessed, so a code lasts ten minutes, works once, and tries
 * are strictly limited. Drivers can see addresses, so they also need the last
 * four digits of their number, and one wrong answer ends the code.
 */
import "server-only";
import { randomInt } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { requirePerson, signInPerson, type Viewer } from "./auth";
import { currentTime } from "./clock";
import { attemptKey, decryptText } from "./crypto";
import { getDb } from "./db";
import { deviceCodes, people } from "./schema";

const TEN_MINUTES = 10 * 60 * 1000;

/**
 * A keyed hash, because there are only a million codes. A plain one could be
 * reversed by trying them all.
 */
const hashCode = (code: string) => attemptKey("device-code", code);

const stillWorks = () =>
  and(isNull(deviceCodes.usedAt), gt(deviceCodes.expiresAt, currentTime()));

/** Makes a code for the person using this phone. It replaces their last one. */
export async function createCode(viewer: Viewer): Promise<string> {
  requirePerson(viewer);
  const db = getDb();
  await db.delete(deviceCodes).where(eq(deviceCodes.personId, viewer.personId));
  // Two people must never hold the same code at the same moment.
  for (let tries = 0; tries < 5; tries++) {
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const [taken] = await db
      .select({ id: deviceCodes.id })
      .from(deviceCodes)
      .where(and(eq(deviceCodes.codeHash, hashCode(code)), stillWorks()));
    if (taken) continue;
    await db.insert(deviceCodes).values({
      personId: viewer.personId,
      codeHash: hashCode(code),
      phoneConfirmed: viewer.isLinked,
      expiresAt: new Date(currentTime().getTime() + TEN_MINUTES),
    });
    return code;
  }
  throw new Error("No free code was found");
}

export type CodeResult =
  { status: "ok"; isDriver: boolean } | { status: "needs-digits" } | { status: "bad" };

/** Signs this phone in with a code. Open to everyone: the code is the proof. */
export async function redeemCode(code: string, digits: string): Promise<CodeResult> {
  const db = getDb();
  const found = await db
    .select({ code: deviceCodes, person: people })
    .from(deviceCodes)
    .innerJoin(people, eq(people.id, deviceCodes.personId))
    .where(
      and(eq(deviceCodes.codeHash, hashCode(code)), stillWorks(), isNull(people.erasedAt)),
    );
  const [match] = found;
  if (!match?.person.phoneEncrypted || found.length > 1) return { status: "bad" };
  const isDriver = match.person.driverStatus !== "none";
  if (isDriver && !digits) return { status: "needs-digits" };

  // Used up before the digits are checked, so it cannot be tried a second time,
  // not even by two requests at the same moment.
  const used = await db
    .update(deviceCodes)
    .set({ usedAt: currentTime() })
    .where(and(eq(deviceCodes.id, match.code.id), stillWorks()))
    .returning({ id: deviceCodes.id });
  if (used.length === 0) return { status: "bad" };
  if (
    isDriver &&
    decryptText(match.person.phoneEncrypted, "person.phone").slice(-4) !== digits
  ) {
    return { status: "bad" };
  }
  // The new phone is trusted exactly as much as the one that showed the code.
  await signInPerson(match.person.id, isDriver && match.code.phoneConfirmed);
  return { status: "ok", isDriver };
}
