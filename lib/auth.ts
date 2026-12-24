/**
 * Who is using this phone.
 *
 * Riders and drivers have no password. Their phone holds a random token in a
 * cookie, and the database holds only its hash.
 *
 * Families share phones, so one cookie can remember up to four people as
 * "token.token.token". The first one is active. An empty first place means
 * "someone else": the others are remembered but nobody is signed in.
 *
 * A Viewer is the proof of who is asking. Data functions take one and check
 * it themselves (SPEC.md 11.2).
 */
import "server-only";
import { and, eq, gt, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { currentTime } from "./clock";
import {
  COORDINATOR_COOKIE,
  COORDINATOR_SECONDS,
  cookieSettings,
  PEOPLE_COOKIE,
  PERSON_SECONDS,
} from "./cookies";
import { createToken, hashToken, verifyPassword } from "./crypto";
import { getDb } from "./db";
import { getEnv } from "./env";
import { passwordWasRight, startPasswordTry } from "./rate-limit";
import { auditLog, people, sessions } from "./schema";

export type PersonViewer = {
  role: "person";
  personId: string;
  sessionId: string;
  /**
   * This phone opened the private link sent to that person's own number, so it
   * really is theirs. Drivers need it before they see any address (18.7).
   */
  isLinked: boolean;
};
export type CoordinatorViewer = { role: "coordinator"; sessionId: string };
export type Viewer = PersonViewer | CoordinatorViewer | null;

/** Thrown when code reaches data it has no right to. Pages check first, so people never see it. */
export class NotAllowedError extends Error {
  constructor() {
    super("Not allowed");
  }
}

export function requireCoordinator(viewer: Viewer): asserts viewer is CoordinatorViewer {
  if (viewer?.role !== "coordinator") throw new NotAllowedError();
}

export function requirePerson(viewer: Viewer): asserts viewer is PersonViewer {
  if (viewer?.role !== "person") throw new NotAllowedError();
}

const MOST_PEOPLE = 4;
const DAY = 24 * 60 * 60 * 1000;
const secondsFrom = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000);

/** Changing the password changes this, which ends every older coordinator session. */
const passwordFingerprint = () => hashToken(getEnv().COORDINATOR_PASSWORD_HASH);

const NOTICE_DAYS = 60;

/**
 * Whether a coordinator's device may still get notices. Longer than the 12
 * hours it can open the board for, because notices hold nothing private (18.8).
 */
export const coordinatorSessionIsGood = (session: typeof sessions.$inferSelect): boolean =>
  session.role === "coordinator" &&
  session.passwordFingerprint === passwordFingerprint() &&
  currentTime().getTime() - session.lastUsedAt.getTime() < NOTICE_DAYS * DAY;

// ---------------------------------------------------------------- Looking up a session

/** Checks a token from a cookie. Exported for tests; pages use getPerson and getCoordinator. */
export async function findViewer(token: string, role: "person" | "coordinator") {
  if (!token) return null;
  const now = currentTime();
  const [session] = await getDb()
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        eq(sessions.role, role),
        gt(sessions.expiresAt, now),
      ),
    );
  if (!session) return null;

  if (role === "coordinator") {
    if (session.passwordFingerprint !== passwordFingerprint()) return null;
    return { role, sessionId: session.id } as const;
  }
  if (!session.personId) return null;

  // Being used keeps it alive. Once a day is enough, and saves a write on
  // every page. proxy.ts renews the cookie to match.
  if (now.getTime() - session.lastUsedAt.getTime() > DAY) {
    await getDb()
      .update(sessions)
      .set({ lastUsedAt: now, expiresAt: secondsFrom(now, PERSON_SECONDS) })
      .where(eq(sessions.id, session.id));
    await getDb()
      .update(people)
      .set({ lastActiveAt: now })
      .where(eq(people.id, session.personId));
  }
  return {
    role,
    personId: session.personId,
    sessionId: session.id,
    isLinked: session.phoneConfirmed,
  } as const;
}

async function peopleTokens(): Promise<string[]> {
  return (await cookies()).get(PEOPLE_COOKIE)?.value.split(".") ?? [];
}

/** The active rider or driver on this phone. Asked once per page, however many parts need it. */
export const getPerson = cache(async (): Promise<PersonViewer | null> => {
  const viewer = await findViewer((await peopleTokens())[0] ?? "", "person");
  return viewer?.role === "person" ? viewer : null;
});

/** The coordinator, if this device has signed in. */
export const getCoordinator = cache(async (): Promise<CoordinatorViewer | null> => {
  const token = (await cookies()).get(COORDINATOR_COOKIE)?.value ?? "";
  const viewer = await findViewer(token, "coordinator");
  return viewer?.role === "coordinator" ? viewer : null;
});

// ---------------------------------------------------------------- People sharing a phone

async function savePeopleTokens(tokens: string[]) {
  const jar = await cookies();
  if (tokens.some(Boolean)) {
    jar.set(PEOPLE_COOKIE, tokens.join("."), cookieSettings(PERSON_SECONDS));
  } else {
    // A __Host- cookie is only removed by one with the same settings.
    jar.set(PEOPLE_COOKIE, "", cookieSettings(0));
  }
}

/** Everyone this phone remembers, by first name only. */
export async function rememberedPeople() {
  const tokens = (await peopleTokens()).filter(Boolean);
  if (tokens.length === 0) return [];
  const active = await getPerson();
  const rows = await getDb()
    .select({ sessionId: sessions.id, firstName: people.firstName })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.personId))
    .where(
      and(
        inArray(sessions.tokenHash, tokens.map(hashToken)),
        gt(sessions.expiresAt, currentTime()),
      ),
    )
    .orderBy(people.firstName);
  return rows.map((row) => ({ ...row, isActive: row.sessionId === active?.sessionId }));
}

/** This phone's session for a person, if it already has one. */
async function sessionHere(personId: string) {
  for (const token of await peopleTokens()) {
    const viewer = await findViewer(token, "person");
    if (viewer?.role === "person" && viewer.personId === personId) return viewer;
  }
  return null;
}

export const isKnownHere = async (personId: string) => (await sessionHere(personId)) !== null;

/** Signs someone in on this phone and makes them active. Call only from an action. */
export async function signInPerson(personId: string, isLinked = false): Promise<void> {
  const existing = await sessionHere(personId);
  if (existing) {
    if (isLinked) {
      await getDb()
        .update(sessions)
        .set({ phoneConfirmed: true })
        .where(eq(sessions.id, existing.sessionId));
    }
    await switchPerson(existing.sessionId);
    return;
  }
  const now = currentTime();
  const token = createToken();
  await getDb()
    .insert(sessions)
    .values({
      tokenHash: hashToken(token),
      role: "person",
      personId,
      phoneConfirmed: isLinked,
      expiresAt: secondsFrom(now, PERSON_SECONDS),
      lastUsedAt: now,
    });

  const others = (await peopleTokens()).filter(Boolean);
  const forgotten = others.slice(MOST_PEOPLE - 1);
  if (forgotten.length > 0) {
    await getDb()
      .delete(sessions)
      .where(inArray(sessions.tokenHash, forgotten.map(hashToken)));
  }
  await savePeopleTokens([token, ...others.slice(0, MOST_PEOPLE - 1)]);
}

/**
 * Makes another remembered person active. The session ID only picks between
 * tokens already in this phone's cookie, so it cannot reach anyone else. False
 * means this phone does not know them.
 */
export async function switchPerson(sessionId: string): Promise<boolean> {
  const tokens = (await peopleTokens()).filter(Boolean);
  for (const token of tokens) {
    const viewer = await findViewer(token, "person");
    if (viewer?.sessionId === sessionId) {
      await savePeopleTokens([token, ...tokens.filter((other) => other !== token)]);
      return true;
    }
  }
  return false;
}

/** "Someone else": nobody is active, but the others are still remembered. */
export async function clearActivePerson(): Promise<void> {
  await savePeopleTokens(["", ...(await peopleTokens()).filter(Boolean)]);
}

/** Makes this phone forget the active person. */
export async function signOutPerson(viewer: Viewer): Promise<void> {
  requirePerson(viewer);
  await getDb().delete(sessions).where(eq(sessions.id, viewer.sessionId));
  const [, ...others] = await peopleTokens();
  await savePeopleTokens(["", ...others.filter(Boolean)]);
}

// ---------------------------------------------------------------- Coordinator

export type SignInResult = "ok" | "wrong" | { waitSeconds: number };

/** Checks the shared password and signs this device in for 12 hours. */
export async function signInCoordinator(
  password: string,
  source: string,
): Promise<SignInResult> {
  const waitSeconds = await startPasswordTry(source);
  if (waitSeconds > 0) return { waitSeconds };
  if (!(await verifyPassword(password, getEnv().COORDINATOR_PASSWORD_HASH))) return "wrong";
  await passwordWasRight(source);

  const now = currentTime();
  const token = createToken();
  await getDb()
    .insert(sessions)
    .values({
      tokenHash: hashToken(token),
      role: "coordinator",
      passwordFingerprint: passwordFingerprint(),
      expiresAt: secondsFrom(now, COORDINATOR_SECONDS),
      lastUsedAt: now,
    });
  await getDb()
    .insert(auditLog)
    .values({ actorRole: "coordinator", action: "signed_in", targetType: "session" });
  (await cookies()).set(COORDINATOR_COOKIE, token, cookieSettings(COORDINATOR_SECONDS));
  return "ok";
}

/** Signs out this device, or every coordinator device. */
export async function signOutCoordinator(viewer: Viewer, everywhere: boolean): Promise<void> {
  requireCoordinator(viewer);
  await getDb()
    .delete(sessions)
    .where(everywhere ? eq(sessions.role, "coordinator") : eq(sessions.id, viewer.sessionId));
  if (everywhere) {
    await getDb().insert(auditLog).values({
      actorRole: "coordinator",
      action: "signed_out_everywhere",
      targetType: "session",
    });
  }
  (await cookies()).set(COORDINATOR_COOKIE, "", cookieSettings(0));
}
