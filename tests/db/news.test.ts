/** Sending notices: the right phones, once each, and never in the way of a ride. */
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { giveRideBack, takeOpenRide } from "@/actions/driver";
import { GET as openNotice } from "@/app/open/route";
import { GET as runJob } from "@/app/api/daily/route";
import {
  getCoordinator,
  getPerson,
  signInCoordinator,
  signInPerson,
  signOutCoordinator,
  signOutPerson,
} from "@/lib/auth";
import { createCode, redeemCode } from "@/lib/codes";
import { PEOPLE_COOKIE } from "@/lib/cookies";
import type { Database } from "@/lib/db";
import { getDriverStatus, signUpAsDriver } from "@/lib/drivers";
import { createLink, setDriverStatus } from "@/lib/links";
import { answerOffer, offerRide, releaseRide, saveAnswer, takeRide } from "@/lib/matching";
import { sendNews } from "@/lib/news";
import {
  forgetDevice,
  getNoticeSettings,
  peopleWithNotices,
  renewDevice,
  saveDevice,
  saveNoticeChoice,
} from "@/lib/push";
import { cancelRides, saveNewRequest } from "@/lib/requests";
import { sayReady } from "@/lib/rider";
import * as schema from "@/lib/schema";
import { getThisSunday, saveSunday } from "@/lib/sundays";
import type { RideInput } from "@/lib/validation";
import { seedDatabase } from "@/scripts/seed";
import { TEST_ENV, TEST_PASSWORD } from "../test-env";
import { coordinator, shortcuts } from "./helpers";
import { clock, newPhone, pickUp, THURSDAY, type Phone } from "./phone";
import { closeAppDatabase, createTestDatabase } from "./setup";

/** Stands in for Google's and Apple's servers. */
const push = vi.hoisted(() => ({
  sent: [] as { endpoint: string; text: string; opens: string; raw: string }[],
  /** The error each address answers with. */
  failures: new Map<string, number>(),
}));
const later = vi.hoisted(() => [] as (() => Promise<void>)[]);

vi.mock("web-push", () => ({
  sendNotification: async ({ endpoint }: { endpoint: string }, raw: string) => {
    const status = push.failures.get(endpoint);
    if (status) throw Object.assign(new Error("Refused"), { statusCode: status, endpoint });
    const { body, navigate } = JSON.parse(raw).notification;
    push.sent.push({ endpoint, text: body, opens: navigate, raw });
  },
}));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => later.push(work) }));
vi.mock("next/headers", async () => (await import("./phone")).nextHeaders);
vi.mock("next/cache", () => ({ refresh: () => undefined }));
vi.mock("@/lib/clock", async () => {
  const { clock } = await import("./phone");
  return { currentTime: () => clock.now };
});

let db: Database;
let pool: Pool;
const { viewerFor, requestOf, yes, personNamed, change } = shortcuts(() => db);

beforeAll(async () => {
  ({ db, pool } = await createTestDatabase("news"));
});
afterAll(async () => {
  await closeAppDatabase();
  await pool.end();
});
beforeEach(async () => {
  clock.now = THURSDAY;
  pickUp(newPhone());
  await seedDatabase(db, THURSDAY);
  // The invented Sunday starts with plenty of news. Everyone has heard it already.
  await sendNews();
  await db.delete(schema.notificationLog).where(eq(schema.notificationLog.kind, "open-rides"));
  push.sent.length = 0;
  push.failures.clear();
  later.length = 0;
});

const address = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const device = (name: string) => ({
  endpoint: address(name),
  keys: { p256dh: "x".repeat(87), auth: "x".repeat(22) },
});

/** Signs someone in on a phone with notifications on. Returns the phone. */
async function phoneOf(
  firstName: string,
  { name = firstName, isLinked = true, phone = newPhone() as Phone } = {},
) {
  pickUp(phone);
  await signInPerson((await personNamed(firstName)).id, isLinked);
  await saveDevice(await getPerson(), device(name));
  return phone;
}
async function coordinatorDevice(name = "board", phone: Phone = newPhone()) {
  pickUp(phone);
  await signInCoordinator(TEST_PASSWORD, name);
  await saveDevice(await getCoordinator(), device(name));
  return phone;
}

/** What each phone got since the last time, as "name: words". */
async function heard() {
  await sendNews();
  const all = push.sent.map(({ endpoint, text }) => `${endpoint.split("/").pop()}: ${text}`);
  push.sent.length = 0;
  return all.sort();
}
const job = (secret = TEST_ENV.CRON_SECRET) =>
  runJob(
    new Request("http://localhost/api/daily", {
      headers: { authorization: `Bearer ${secret}` },
    }),
  );

const aRide: RideInput = {
  landmarkId: null,
  address: "9 Example Street",
  unit: "Unit 7",
  headcount: 1,
  direction: "to_church",
  readyFrom: "09:15",
  carSeat: "none",
  adultTravelling: true,
  note: "The blue door",
};

describe("news of a ride", () => {
  it("reaches the rider when a driver takes it, once, however often it runs", async () => {
    await phoneOf("Naomi");
    await takeRide(await viewerFor("Samuel"), await requestOf("Naomi"), ["to_church"]);
    // Two at the same moment, as on two servers.
    await Promise.all([sendNews(), sendNews(), sendNews()]);
    expect(await heard()).toEqual(["Naomi: You have a driver for Sunday. Tap for details."]);
    expect(await heard()).toEqual([]);
  });

  it("follows an offer from the coordinator to the driver and back", async () => {
    await phoneOf("Samuel");
    await phoneOf("Naomi");
    await coordinatorDevice();
    const samuel = await viewerFor("Samuel");
    const request = await requestOf("Naomi");
    await offerRide(coordinator, request, samuel.personId, ["to_church"], false);
    expect(await heard()).toEqual(["Samuel: Could you help with a ride on Sunday?"]);
    await answerOffer(samuel, request, true);
    expect(await heard()).toEqual([
      "Naomi: You have a driver for Sunday. Tap for details.",
      "board: A driver replied to your offer.",
    ]);
    await cancelRides(await viewerFor("Naomi"), request, "all");
    expect(await heard()).toEqual(["Samuel: A ride has changed. Tap to see."]);
  });

  it("tells everyone who needs to know when a driver backs out", async () => {
    await phoneOf("Ada");
    await phoneOf("Ben");
    await phoneOf("Samuel");
    await phoneOf("Esther");
    await coordinatorDevice();
    await saveAnswer(
      await viewerFor("Samuel"),
      (await viewerFor("Samuel")).personId,
      await yes({ seats: 7 }),
    );
    await sendNews();
    push.sent.length = 0;
    await releaseRide(await viewerFor("Ben"), await requestOf("Ada"), ["to_church"]);
    // Not Ben, who gave it back, nor Esther, who has not said she can drive.
    expect(await heard()).toEqual([
      "Ada: We’re finding you another driver.",
      "Samuel: A ride needs a new driver.",
      "board: A ride needs a new driver.",
    ]);
  });

  it("tells a driver about a change, and about 'I'm ready' once", async () => {
    await phoneOf("Ben");
    await change("Ada", { note: "Now the red door" });
    expect(await heard()).toEqual(["Ben: A ride has changed. Tap to see."]);
    clock.now = new Date("2026-12-27T14:10:00Z");
    await sayReady(await viewerFor("Ada"), "to_church");
    clock.now = new Date("2026-12-27T14:12:00Z");
    await sayReady(await viewerFor("Ada"), "to_church");
    expect(await heard()).toEqual([
      expect.stringMatching(/^Ben: Your rider near .+ is ready\.$/),
    ]);
  });

  it("is held overnight and sent in the morning if it is still true", async () => {
    await phoneOf("Naomi");
    clock.now = new Date("2026-12-25T03:00:00Z"); // Thursday, 10 PM.
    await takeRide(await viewerFor("Samuel"), await requestOf("Naomi"), ["to_church"]);
    expect(await heard()).toEqual([]);
    clock.now = new Date("2026-12-25T12:05:00Z"); // Friday, 7:05 AM.
    await job();
    expect(push.sent.map(({ text }) => text)).toEqual([
      "You have a driver for Sunday. Tap for details.",
    ]);
  });

  it("is held overnight and dropped if it stops being true", async () => {
    await phoneOf("Naomi");
    const samuel = await viewerFor("Samuel");
    clock.now = new Date("2026-12-25T03:00:00Z"); // Thursday, 10 PM.
    await takeRide(samuel, await requestOf("Naomi"), ["to_church"]);
    expect(await heard()).toEqual([]);
    await cancelRides(await viewerFor("Naomi"), await requestOf("Naomi"), "all");
    clock.now = new Date("2026-12-25T12:05:00Z"); // Friday, 7:05 AM.
    expect((await job()).status).toBe(204);
    expect(push.sent).toEqual([]);
  });

  it("covers a cancelled Sunday and new times", async () => {
    await phoneOf("Ada");
    await phoneOf("Ben");
    await phoneOf("Esther");
    const sunday = await getThisSunday();
    const input = {
      serviceTime: "10:00",
      pickupStart: "08:30",
      pickupEnd: "10:00",
      cutoffTime: "20:00",
      notice: "",
      isCancelled: false,
    };
    clock.now = new Date("2026-12-24T18:00:00Z");
    await saveSunday(coordinator, sunday.id, input, true);
    expect(await heard()).toEqual([
      "Ada: This Sunday’s times have changed. Tap to see.",
      "Ben: This Sunday’s times have changed. Tap to see.",
    ]);
    // Only the notice changes, so nobody is told again.
    await saveSunday(coordinator, sunday.id, { ...input, notice: "Park behind" }, true);
    expect(await heard()).toEqual([]);
    await saveSunday(coordinator, sunday.id, { ...input, isCancelled: true }, true);
    expect(await heard()).toEqual([
      "Ada: There are no rides this Sunday. Tap to see.",
      "Ben: There are no rides this Sunday. Tap to see.",
    ]);
  });
});

describe("private details", () => {
  it("never appear, whatever happens", async () => {
    const names = ["Ada", "Ben", "Samuel", "Grace", "Naomi", "Joy", "Daniel"];
    for (const name of names) await phoneOf(name);
    await coordinatorDevice();
    // A name, address and note that would be easy to spot.
    const joy = await viewerFor("Joy");
    await cancelRides(joy, await requestOf("Joy"), "all");
    await saveNewRequest(joy, joy.personId, await getThisSunday(), aRide);
    await takeRide(await viewerFor("Samuel"), await requestOf("Joy"), ["to_church"]);
    await sendNews();
    await releaseRide(await viewerFor("Samuel"), await requestOf("Joy"), ["to_church"]);
    await sendNews();
    const { token } = await tokenFor("Daniel");
    clock.now = new Date("2026-12-24T23:05:00Z");
    await job();
    clock.now = new Date("2026-12-26T23:05:00Z");
    await job();

    expect(push.sent.length).toBeGreaterThan(8);
    const everything = push.sent.map(({ raw }) => raw).join("\n");
    const people = await db.select().from(schema.people);
    for (const { firstName, lastName } of people) {
      expect(everything).not.toContain(firstName);
      expect(everything).not.toContain(lastName);
    }
    expect(everything).not.toMatch(/Example Street|Unit 7|blue door|705555|\/go\b/);
    expect(everything).not.toContain(token);
    // Nothing readable in the database either.
    const log = JSON.stringify(await db.select().from(schema.notificationLog));
    expect(log).not.toMatch(/Tap|driver for|Trent/);
  });

  /** Approves someone, which makes a private link. */
  async function tokenFor(firstName: string) {
    const link = await createLink(coordinator, (await personNamed(firstName)).id, true);
    return { token: link!.url.split("#")[1]! };
  }

  it("about rides reach only approved drivers, on phones that opened their link", async () => {
    await phoneOf("Samuel", { name: "linked" });
    await phoneOf("Samuel", { name: "not-linked", isLinked: false });
    await phoneOf("Daniel");
    await phoneOf("Grace");
    await setDriverStatus(coordinator, (await personNamed("Grace")).id, "paused");
    await sendNews();
    push.sent.length = 0;
    // Mercy's ride went back when Grace was paused, and Samuel has just heard about it.
    clock.now = new Date(THURSDAY.getTime() + 3 * 3_600_000);
    const joy = await viewerFor("Joy");
    await cancelRides(joy, await requestOf("Joy"), "all");
    await saveNewRequest(joy, joy.personId, await getThisSunday(), aRide);
    const got = (await heard()).filter((line) => line.includes("need"));
    expect(got).toEqual([
      expect.stringMatching(/^linked: \d+ people need a ride on Sunday\.$/),
    ]);
  });

  it("tells a new driver they are approved before their link is opened", async () => {
    await coordinatorDevice();
    await phoneOf("Joy", { isLinked: false });
    const joy = await viewerFor("Joy");
    await signUpAsDriver(joy, {
      landmarkId: (await personNamed("Joy")).landmarkId ?? (await yes()).landmarkId,
      seats: 4,
      licence: "on",
      insured: "on",
      private: "on",
    });
    expect(await heard()).toEqual(["board: A new driver is waiting for approval."]);
    await tokenFor("Joy");
    expect(await heard()).toEqual(["Joy: You’re approved to drive. Thank you!"]);
  });
});

describe("devices", () => {
  const takeNaomi = async () => {
    await takeRide(await viewerFor("Samuel"), await requestOf("Naomi"), ["to_church"]);
  };

  it("all get it, and one that has gone is forgotten", async () => {
    await phoneOf("Naomi", { name: "old" });
    await phoneOf("Naomi", { name: "new" });
    await phoneOf("Naomi", { name: "busy" });
    push.failures.set(address("old"), 410).set(address("busy"), 500);
    await takeNaomi();
    expect(await heard()).toEqual(["new: You have a driver for Sunday. Tap for details."]);
    // "busy" may work next time.
    expect(await db.$count(schema.pushSubscriptions)).toBe(2);
  });

  it("stop when someone signs out, turns them off, or their link is replaced", async () => {
    await phoneOf("Naomi", { name: "signed-out" });
    await signOutPerson(await getPerson());
    await phoneOf("Naomi", { name: "turned-off" });
    await forgetDevice(await getPerson());
    await takeNaomi();
    expect(await heard()).toEqual([]);
    await phoneOf("Naomi", { name: "lost" });
    await createLink(coordinator, (await personNamed("Naomi")).id, false);
    expect(await db.$count(schema.pushSubscriptions)).toBe(0);
  });

  it("shared by a family say who it is for, and open as that person", async () => {
    const phone = await phoneOf("Naomi", { name: "family" });
    await phoneOf("Joy", { name: "family", phone });
    await takeNaomi();
    await sendNews();
    const [notice] = push.sent;
    expect(push.sent).toHaveLength(1);
    expect(notice?.text).toBe("Naomi: You have a driver for Sunday. Tap for details.");

    // Joy used it last. Tapping makes Naomi active and leaves Joy remembered.
    pickUp(phone);
    expect(await getPerson()).toMatchObject({ personId: (await personNamed("Joy")).id });
    const tap = (url: string) => openNotice({ nextUrl: new URL(url) } as never);
    const goesTo = (path: string) => ({ digest: expect.stringContaining(`;${path};`) });
    await expect(tap(notice!.opens)).rejects.toMatchObject(goesTo("/ride"));
    expect(await getPerson()).toMatchObject({ personId: (await personNamed("Naomi")).id });
    expect(phone.get(PEOPLE_COOKIE)?.value.split(".")).toHaveLength(2);

    // The same link on a stranger's phone, or one that points elsewhere, opens nothing.
    pickUp(newPhone());
    await expect(tap(notice!.opens)).rejects.toMatchObject(goesTo("/"));
    expect(await getPerson()).toBeNull();
    pickUp(phone);
    await expect(
      tap(notice!.opens.replace("%2Fride", "https%3A%2F%2Fexample.org")),
    ).rejects.toMatchObject(goesTo("/"));
  });

  it("shared by a coordinator who drives get both kinds, marked apart", async () => {
    const phone = await phoneOf("Samuel", { name: "both" });
    await coordinatorDevice("both", phone);
    await offerRide(
      coordinator,
      await requestOf("Naomi"),
      (await viewerFor("Samuel")).personId,
      ["to_church"],
      false,
    );
    await releaseRide(await viewerFor("Ben"), await requestOf("Ada"), ["to_church"]);
    await sendNews();
    const ownLines = push.sent.map(({ text, opens }) => [text, new URL(opens).pathname]);
    expect(ownLines).toContainEqual(["Samuel: Could you help with a ride on Sunday?", "/open"]);
    expect(ownLines).toContainEqual(["Coordinator: A ride needs a new driver.", "/board"]);
    // Turning one off leaves the other on.
    pickUp(phone);
    await forgetDevice(await getCoordinator());
    expect([...(await peopleWithNotices(coordinator))]).toEqual([
      (await personNamed("Samuel")).id,
    ]);
  });

  it("move with a changed push address, but never turn themselves on", async () => {
    await phoneOf("Naomi", { name: "before" });
    const naomi = await getPerson();
    expect(await renewDevice(naomi, device("after"))).toBe(true);
    await takeNaomi();
    expect(await heard()).toEqual(["after: You have a driver for Sunday. Tap for details."]);
    await forgetDevice(naomi);
    expect(await renewDevice(naomi, device("after"))).toBe(false);
    expect(await db.$count(schema.pushSubscriptions)).toBe(0);
  });
});

describe("the coordinator's device", () => {
  const backOut = async () => {
    await releaseRide(await viewerFor("Ben"), await requestOf("Ada"), ["to_church"]);
  };
  /** Signed in this many days before the invented Thursday. */
  async function signedInBefore(days: number) {
    clock.now = new Date(THURSDAY.getTime() - days * 86_400_000);
    const phone = await coordinatorDevice();
    clock.now = THURSDAY;
    return phone;
  }

  it("keeps getting notices after 12 hours, though the board needs the password", async () => {
    await signedInBefore(59);
    expect(await getCoordinator()).toBeNull();
    await backOut();
    expect(await heard()).toEqual(["board: A ride needs a new driver."]);
  });

  it("stops after 60 days, or when the password changes", async () => {
    await signedInBefore(60);
    await backOut();
    expect(await heard()).toEqual([]);
    await coordinatorDevice("other");
    await db
      .update(schema.sessions)
      .set({ passwordFingerprint: "of an older password" })
      .where(eq(schema.sessions.role, "coordinator"));
    await releaseRide(await viewerFor("Ben"), await requestOf("Ada"), ["from_church"]);
    expect(await heard()).toEqual([]);
  });

  it("gets one notice after signing in again, and none after signing out", async () => {
    const phone = await signedInBefore(1);
    await signInCoordinator(TEST_PASSWORD, "board");
    pickUp(phone);
    // The board does this when it opens.
    expect(await renewDevice(await getCoordinator(), device("board"))).toBe(true);
    await backOut();
    expect(await heard()).toEqual(["board: A ride needs a new driver."]);
    await signOutCoordinator(await getCoordinator(), false);
    expect(await db.$count(schema.pushSubscriptions)).toBe(0);
  });
});

describe("the scheduled job", () => {
  it("refuses anyone without the secret", async () => {
    await phoneOf("Naomi");
    clock.now = new Date("2026-12-24T23:05:00Z");
    expect((await job("wrong")).status).toBe(401);
    expect((await runJob(new Request("http://localhost/api/daily"))).status).toBe(401);
    expect(push.sent).toEqual([]);
  });

  it("asks on Thursday evening, once, and makes next Sunday ready", async () => {
    await phoneOf("Esther");
    await phoneOf("Ben");
    await phoneOf("Naomi");
    clock.now = new Date("2026-12-24T23:05:00Z"); // 6:05 PM.
    await Promise.all([job(), job()]);
    await job();
    const got = push.sent.map(({ endpoint, text }) => [endpoint, text]);
    // Ben has answered and Naomi has asked for a ride.
    expect(got).toEqual([
      [address("Esther"), "Can you drive this Sunday? Even one seat helps."],
    ]);
    const dates = (await db.select().from(schema.services)).map((row) => row.serviceDate);
    expect(dates).toContain("2027-01-03");
  });

  it("asks drivers again on Saturday while rides are open", async () => {
    await phoneOf("Esther");
    await phoneOf("Naomi");
    clock.now = new Date("2026-12-26T23:05:00Z");
    await job();
    expect(push.sent.map(({ endpoint }) => endpoint)).toEqual([address("Esther")]);
    expect(push.sent[0]?.text).toMatch(
      /^\d+ people still need a ride tomorrow\. Can you help\?$/,
    );
  });
});

describe("a failed notification", () => {
  it("never stops a driver taking a ride or giving it back", async () => {
    await phoneOf("Naomi");
    push.failures.set(address("Naomi"), 500);
    const phone = newPhone();
    pickUp(phone);
    await signInPerson((await personNamed("Samuel")).id, true);
    const form = new FormData();
    form.set("id", await requestOf("Naomi"));
    form.set("direction", "to_church");
    expect(await takeOpenRide({}, form)).toEqual({ saved: true });
    // Sending waits until the answer has gone, and does not fail even then.
    expect(later).toHaveLength(1);
    await expect(later[0]!()).resolves.toBeUndefined();
    await giveRideBack(form);
    expect(later).toHaveLength(2);
  });
});

describe("choices", () => {
  it("hide the question for four weeks after 'Not now', or while it is on", async () => {
    const naomi = await viewerFor("Naomi");
    // A session that exists, unlike the shortcut's.
    pickUp(newPhone());
    await signInPerson(naomi.personId);
    const viewer = await getPerson();
    expect((await getNoticeSettings(viewer)).mayAsk).toBe(true);
    await saveNoticeChoice(viewer, "not-now");
    expect((await getNoticeSettings(viewer)).mayAsk).toBe(false);
    clock.now = new Date(THURSDAY.getTime() + 28.1 * 86_400_000);
    expect((await getNoticeSettings(viewer)).mayAsk).toBe(true);
    await saveDevice(viewer, device("Naomi"));
    expect((await getNoticeSettings(viewer)).mayAsk).toBe(false);
  });

  it("stop the kinds that were switched off, and nothing else", async () => {
    await phoneOf("Esther");
    const esther = await getPerson();
    await saveNoticeChoice(esther, { weeklyReminder: false });
    await saveNoticeChoice(esther, { openRides: false });
    expect(await getNoticeSettings(esther)).toMatchObject({
      weeklyReminder: false,
      openRides: false,
    });
    clock.now = new Date("2026-12-24T23:05:00Z");
    await job();
    clock.now = new Date("2026-12-26T23:05:00Z");
    await job();
    expect(push.sent).toEqual([]);
  });
});

describe("a six-digit code", () => {
  const codeFor = async (firstName: string, isLinked = true) => {
    pickUp(newPhone());
    await signInPerson((await personNamed(firstName)).id, isLinked);
    const code = await createCode(await getPerson());
    pickUp(newPhone());
    return code;
  };

  it("signs a rider in once, within ten minutes, and is stored only as a hash", async () => {
    const code = await codeFor("Naomi");
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(await db.select().from(schema.deviceCodes))).not.toContain(code);
    expect(await redeemCode(code, "")).toEqual({ status: "ok", isDriver: false });
    expect(await getPerson()).toMatchObject({ personId: (await personNamed("Naomi")).id });
    pickUp(newPhone());
    expect(await redeemCode(code, "")).toEqual({ status: "bad" });

    const old = await codeFor("Naomi");
    clock.now = new Date(THURSDAY.getTime() + 10 * 60_000);
    expect(await redeemCode(old, "")).toEqual({ status: "bad" });
    expect(await getPerson()).toBeNull();
  });

  it("signs in only one of two phones that use it at the same moment", async () => {
    const code = await codeFor("Naomi");
    const results = await Promise.all([redeemCode(code, ""), redeemCode(code, "")]);
    expect(results.map(({ status }) => status).sort()).toEqual(["bad", "ok"]);
  });

  it("asks a driver for the last four digits, and gives one try", async () => {
    const code = await codeFor("Ben");
    expect(await redeemCode(code, "")).toEqual({ status: "needs-digits" });
    expect(await redeemCode(code, "9999")).toEqual({ status: "bad" });
    expect(await redeemCode(code, "0101")).toEqual({ status: "bad" });
    expect(await getPerson()).toBeNull();

    expect(await redeemCode(await codeFor("Ben"), "0101")).toEqual({
      status: "ok",
      isDriver: true,
    });
    expect((await getDriverStatus((await getPerson())!)).canDrive).toBe(true);
  });

  it("never gives a new phone more trust than the one that showed it", async () => {
    const code = await codeFor("Ben", false);
    expect(await redeemCode(code, "0101")).toEqual({ status: "ok", isDriver: true });
    expect((await getDriverStatus((await getPerson())!)).canDrive).toBe(false);
  });

  it("ends when a newer one is made or the private link is replaced", async () => {
    const first = await codeFor("Naomi");
    const second = await codeFor("Naomi");
    if (first !== second) expect(await redeemCode(first, "")).toEqual({ status: "bad" });
    await createLink(coordinator, (await personNamed("Naomi")).id, false);
    expect(await redeemCode(second, "")).toEqual({ status: "bad" });
  });
});
