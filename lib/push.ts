/**
 * Phones that get notifications: turning them on and off, and sending.
 *
 * A phone's push address comes from the browser, so it is untrusted input. The
 * server later sends requests to it, which is why only the known push services
 * are accepted, both when saving and again before sending (SPEC.md 11.6).
 */
import "server-only";
import { and, eq, gt, inArray, isNull, ne, or, type SQL } from "drizzle-orm";
import { sendNotification } from "web-push";
import {
  coordinatorSessionIsGood,
  requireCoordinator,
  requirePerson,
  type Viewer,
} from "./auth";
import { currentTime } from "./clock";
import { decryptText, encryptText, hashToken } from "./crypto";
import { getDb } from "./db";
import { getEnv } from "./env";
import { COORDINATOR, secondsUseful, type Notice } from "./notices";
import { notificationPreferences, people, pushSubscriptions, sessions } from "./schema";
import { APP_NAME } from "./site";
import { isPushService, type DeviceInput } from "./validation";

type Actor = NonNullable<Viewer>;
const DAY = 24 * 60 * 60 * 1000;
const FOUR_WEEKS = 28 * DAY;

// ---------------------------------------------------------------- Turning on and off

const personOf = (viewer: Actor) => (viewer.role === "person" ? viewer.personId : null);

/** The same person, or the coordinator, whichever session they used. */
const sameOwner = (viewer: Actor): SQL | undefined =>
  viewer.role === "person"
    ? eq(pushSubscriptions.personId, viewer.personId)
    : isNull(pushSubscriptions.personId);

/** Turns notifications on for this person on this device. */
export async function saveDevice(viewer: Viewer, device: DeviceInput): Promise<void> {
  requireViewer(viewer);
  const endpointHash = hashToken(device.endpoint);
  const where = {
    endpointHash,
    endpointEncrypted: encryptText(device.endpoint, "push.endpoint"),
    keysEncrypted: encryptText(JSON.stringify(device.keys), "push.keys"),
  };
  await getDb().transaction(async (tx) => {
    // A coordinator signs in again every 12 hours. Without this, one device would
    // have a row, and get a notice, for each time.
    await tx
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.endpointHash, endpointHash),
          sameOwner(viewer),
          ne(pushSubscriptions.sessionId, viewer.sessionId),
        ),
      );
    await tx
      .insert(pushSubscriptions)
      .values({
        sessionId: viewer.sessionId,
        personId: personOf(viewer),
        role: viewer.role,
        ...where,
      })
      .onConflictDoUpdate({ target: pushSubscriptions.sessionId, set: where });
  });
}

/**
 * Keeps notifications on when the browser changed its push address, or when the
 * coordinator has signed in again. False means they were never on here.
 */
export async function renewDevice(viewer: Viewer, device: DeviceInput): Promise<boolean> {
  requireViewer(viewer);
  const [known] = await getDb()
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(
      and(
        sameOwner(viewer),
        or(
          eq(pushSubscriptions.sessionId, viewer.sessionId),
          eq(pushSubscriptions.endpointHash, hashToken(device.endpoint)),
        ),
      ),
    );
  if (known) await saveDevice(viewer, device);
  return known !== undefined;
}

/** Turns notifications off for this person on this device. Others who share it keep theirs. */
export async function forgetDevice(viewer: Viewer): Promise<void> {
  requireViewer(viewer);
  await getDb()
    .delete(pushSubscriptions)
    .where(eq(pushSubscriptions.sessionId, viewer.sessionId));
}

function requireViewer(viewer: Viewer): asserts viewer is Actor {
  if (viewer?.role === "coordinator") requireCoordinator(viewer);
  else requirePerson(viewer);
}

// ---------------------------------------------------------------- Choices

/** What the switches show, and whether to ask about turning notifications on. */
export async function getNoticeSettings(viewer: Viewer) {
  requireViewer(viewer);
  const db = getDb();
  const [device] = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.sessionId, viewer.sessionId));
  const [choices] =
    viewer.role === "person"
      ? await db
          .select()
          .from(notificationPreferences)
          .where(eq(notificationPreferences.personId, viewer.personId))
      : [];
  const askedAt = choices?.askedAt?.getTime() ?? 0;
  return {
    weeklyReminder: choices?.weeklyReminder ?? true,
    openRides: choices?.openRides ?? true,
    /** "Not now" hides the question for four weeks. */
    mayAsk: !device && currentTime().getTime() - askedAt > FOUR_WEEKS,
  };
}

/** Saves one switch, or remembers "Not now". */
export async function saveNoticeChoice(
  viewer: Viewer,
  choice: { weeklyReminder: boolean } | { openRides: boolean } | "not-now",
): Promise<void> {
  requirePerson(viewer);
  const change = choice === "not-now" ? { askedAt: currentTime() } : choice;
  await getDb()
    .insert(notificationPreferences)
    .values({ personId: viewer.personId, ...change })
    .onConflictDoUpdate({ target: notificationPreferences.personId, set: change });
}

// ---------------------------------------------------------------- Whose notifications are on

/**
 * Every phone that may still get notices, with whose it is.
 *
 * A person's phone counts while they are signed in there. A coordinator's
 * session ends after 12 hours but its notices go on for 60 days, unless the
 * password changes (18.8).
 */
async function devices() {
  const now = currentTime();
  const rows = await getDb()
    .select({ device: pushSubscriptions, session: sessions, person: people })
    .from(pushSubscriptions)
    .innerJoin(sessions, eq(sessions.id, pushSubscriptions.sessionId))
    .leftJoin(people, eq(people.id, pushSubscriptions.personId))
    .where(or(eq(pushSubscriptions.role, "coordinator"), gt(sessions.expiresAt, now)));
  return rows
    .filter(({ session }) => session.role === "person" || coordinatorSessionIsGood(session))
    .map(({ device, session, person }) => ({
      ...device,
      owner: device.personId ?? COORDINATOR,
      firstName: person?.firstName ?? null,
      /** Riders' details only ever go to a phone that proved whose it is (18.7). */
      canDrive: person?.driverStatus === "approved" && session.phoneConfirmed,
    }));
}

/** The people with notifications on somewhere. "On" does not prove a notice was read. */
export async function peopleWithNotices(viewer: Viewer): Promise<Set<string>> {
  requireCoordinator(viewer);
  return new Set((await devices()).map(({ owner }) => owner));
}

// ---------------------------------------------------------------- Sending

/**
 * The message a phone receives. Its shape is the "declarative" standard, which
 * newer iPhones can show by themselves if our own script fails to start.
 */
export function pushMessage(
  notice: Pick<Notice, "text" | "opens" | "to">,
  device: { sessionId: string; firstName: string | null },
  isShared: boolean,
): string {
  const isCoordinator = notice.to === COORDINATOR;
  // On a shared phone, everyone needs to know who it is for.
  const who = isShared ? (isCoordinator ? "Coordinator" : device.firstName) : null;
  // The session's ID opens nothing by itself. It only picks between people this
  // phone already remembers. See app/open/route.ts.
  const path = isCoordinator
    ? notice.opens
    : `/open?${new URLSearchParams({ as: device.sessionId, to: notice.opens })}`;
  return JSON.stringify({
    web_push: 8030,
    notification: {
      title: APP_NAME,
      body: who ? `${who}: ${notice.text}` : notice.text,
      navigate: new URL(path, getEnv().NEXT_PUBLIC_APP_URL).href,
    },
  });
}

const SEND_TIMEOUT = 10_000;

/**
 * Sends each notice to all of that person's phones. Never throws: a phone that
 * cannot be reached must not stop the others.
 */
export async function deliver(notices: Notice[]): Promise<void> {
  if (notices.length === 0) return;
  const all = await devices();
  const jobs = notices.flatMap((notice) =>
    all
      .filter(({ owner, canDrive }) => {
        return owner === notice.to && (notice.as !== "driver" || canDrive);
      })
      .map((device) => ({ notice, device })),
  );
  const gone: string[] = [];
  const reached: string[] = [];
  await Promise.all(
    jobs.map(async ({ notice, device }) => {
      const isShared = all.some(
        (other) => other.endpointHash === device.endpointHash && other.owner !== device.owner,
      );
      try {
        const endpoint = decryptText(device.endpointEncrypted, "push.endpoint");
        if (!isPushService(endpoint)) return gone.push(device.id);
        const env = getEnv();
        await sendNotification(
          { endpoint, keys: JSON.parse(decryptText(device.keysEncrypted, "push.keys")) },
          pushMessage(notice, device, isShared),
          {
            TTL: secondsUseful(notice.kind),
            urgency: "high",
            timeout: SEND_TIMEOUT,
            vapidDetails: {
              subject: env.VAPID_CONTACT,
              publicKey: env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
              privateKey: env.VAPID_PRIVATE_KEY,
            },
          },
        );
        reached.push(device.id);
      } catch (error) {
        // 404 and 410 mean this phone has turned notifications off. Anything else
        // may work next time. Nothing is logged, because the error holds the address.
        const status = error instanceof Error && "statusCode" in error ? error.statusCode : 0;
        if (status === 404 || status === 410) gone.push(device.id);
      }
    }),
  );
  if (gone.length > 0) {
    await getDb().delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  }
  if (reached.length > 0) {
    await getDb()
      .update(pushSubscriptions)
      .set({ lastSuccessAt: currentTime() })
      .where(inArray(pushSubscriptions.id, reached));
  }
}
