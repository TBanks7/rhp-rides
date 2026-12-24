/**
 * Private links: how someone uses the app on another phone, and how a driver
 * proves that a phone number is theirs (SPEC.md 11.3, 18.7).
 *
 * The secret sits after the # in the address, so browsers never send it in a
 * request for a page and it stays out of server logs. We keep only its hash,
 * so a link can be shown once, when it is made.
 */
import "server-only";
import { and, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { isKnownHere, requireCoordinator, signInPerson, type Viewer } from "./auth";
import { currentTime } from "./clock";
import { createToken, decryptText, hashToken } from "./crypto";
import { getDb } from "./db";
import { getEnv } from "./env";
import { releaseEverything } from "./matching";
import { messages, whatsappLink } from "./messages";
import { auditLog, deviceCodes, people, sessions } from "./schema";
import { phoneFriendlyHost, wifiAddresses } from "./wifi";

const MOST_WRONG_DIGITS = 5;

/** The app's own address, for links in messages. */
export async function appAddress(): Promise<string> {
  if (process.env.VERCEL) return getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  // On your own computer, an address that also works from a phone on the same Wi-Fi.
  const host = (await headers()).get("host");
  if (!host) return getEnv().NEXT_PUBLIC_APP_URL;
  const isDevelopment = process.env.NODE_ENV === "development";
  return `http://${isDevelopment ? phoneFriendlyHost(host, wifiAddresses()[0]) : host}`;
}

/**
 * Makes a new private link, which ends the old one.
 *
 * Approving a driver leaves their devices signed in. Replacing a link signs
 * them all out, because it is what you do when a phone is lost.
 */
export async function createLink(viewer: Viewer, personId: string, approve: boolean) {
  requireCoordinator(viewer);
  const token = createToken();
  const now = currentTime();
  const person = await getDb().transaction(async (tx) => {
    const [saved] = await tx
      .update(people)
      .set({
        linkTokenHash: hashToken(token),
        linkFailedAttempts: 0,
        ...(approve && { driverStatus: "approved" as const, approvedAt: now }),
      })
      .where(
        and(
          eq(people.id, personId),
          isNull(people.erasedAt),
          // Nobody becomes a driver without having signed up and agreed to the terms.
          approve
            ? and(
                inArray(people.driverStatus, ["pending", "declined"]),
                isNotNull(people.driverAgreedAt),
              )
            : undefined,
        ),
      )
      .returning();
    if (!saved?.phoneEncrypted) return null;
    if (!approve) {
      await tx.delete(sessions).where(eq(sessions.personId, personId));
      // A lost phone may have just made a code to get back in with.
      await tx.delete(deviceCodes).where(eq(deviceCodes.personId, personId));
    }
    await tx.insert(auditLog).values({
      actorRole: "coordinator",
      action: approve ? "driver_approved" : "link_replaced",
      targetType: "person",
      targetId: personId,
    });
    return saved;
  });
  if (!person?.phoneEncrypted) return null;

  const url = `${await appAddress()}/go#${token}`;
  const firstName = person.firstName ?? "";
  const text = approve ? messages.approved(firstName, url) : messages.newLink(firstName, url);
  return {
    url,
    whatsappHref: whatsappLink(decryptText(person.phoneEncrypted, "person.phone"), text),
  };
}

/** Pauses, declines, removes or brings back a driver. Losing access takes effect at once. */
export async function setDriverStatus(
  viewer: Viewer,
  personId: string,
  status: "approved" | "paused" | "declined" | "none",
): Promise<void> {
  requireCoordinator(viewer);
  // Only someone approved before can come back this way. First approval makes a link.
  const from = {
    approved: ["paused"],
    paused: ["approved"],
    declined: ["pending"],
    none: ["pending", "approved", "paused", "declined"],
  } as const;
  await getDb().transaction(async (tx) => {
    const [person] = await tx
      .select({ status: people.driverStatus })
      .from(people)
      .where(eq(people.id, personId))
      // Not a plain "update" lock. Taking a ride points at this row while holding
      // the car, so a stronger lock would leave the two waiting on each other.
      .for("no key update");
    if (!person || !(from[status] as readonly string[]).includes(person.status)) return;
    await tx.update(people).set({ driverStatus: status }).where(eq(people.id, personId));
    if (status !== "approved") await releaseEverything(tx, viewer, personId);
    await tx.insert(auditLog).values({
      actorRole: "coordinator",
      action: `driver_${status === "none" ? "removed" : status}`,
      targetType: "person",
      targetId: personId,
    });
  });
}

async function findByLink(token: string) {
  const [person] = await getDb()
    .select()
    .from(people)
    .where(and(eq(people.linkTokenHash, hashToken(token)), isNull(people.erasedAt)));
  return person ?? null;
}

/** Drivers can see addresses, so a new phone needs one more proof than the link. */
const needsDigits = async (person: typeof people.$inferSelect) =>
  person.driverStatus !== "none" && !(await isKnownHere(person.id));

export type LinkPreview =
  { status: "ok"; firstName: string; needsDigits: boolean } | { status: "bad" };

/** Says whose link this is. Signs nobody in and changes nothing. Open to everyone. */
export async function previewLink(token: string): Promise<LinkPreview> {
  const person = await findByLink(token);
  if (!person || person.linkFailedAttempts >= MOST_WRONG_DIGITS) return { status: "bad" };
  return {
    status: "ok",
    firstName: person.firstName ?? "",
    needsDigits: await needsDigits(person),
  };
}

export type OpenLinkResult =
  | { status: "ok"; isDriver: boolean }
  | { status: "wrong-digits"; triesLeft: number }
  | { status: "bad" };

/** Signs this phone in with a private link. Open to everyone: the link is the proof. */
export async function openLink(token: string, digits: string): Promise<OpenLinkResult> {
  const person = await findByLink(token);
  if (!person?.phoneEncrypted) return { status: "bad" };
  const isDriver = person.driverStatus !== "none";
  const isKnown = await isKnownHere(person.id);

  if (await needsDigits(person)) {
    // Counted before checking, so many guesses at once cannot slip through.
    const [counted] = await getDb()
      .update(people)
      .set({ linkFailedAttempts: sql`${people.linkFailedAttempts} + 1` })
      .where(
        and(
          eq(people.id, person.id),
          eq(people.linkTokenHash, hashToken(token)),
          lt(people.linkFailedAttempts, MOST_WRONG_DIGITS),
        ),
      )
      .returning({ tries: people.linkFailedAttempts });
    if (!counted) return { status: "bad" };
    if (decryptText(person.phoneEncrypted, "person.phone").slice(-4) !== digits) {
      const triesLeft = MOST_WRONG_DIGITS - counted.tries;
      return triesLeft > 0 ? { status: "wrong-digits", triesLeft } : { status: "bad" };
    }
    await getDb().update(people).set({ linkFailedAttempts: 0 }).where(eq(people.id, person.id));
  } else if (person.linkFailedAttempts >= MOST_WRONG_DIGITS) {
    return { status: "bad" };
  }
  // A rider's link asks for no digits, so it does not count as proof if they
  // become a driver later. Approval sends them a new link.
  await signInPerson(person.id, isDriver || isKnown);
  return { status: "ok", isDriver };
}
