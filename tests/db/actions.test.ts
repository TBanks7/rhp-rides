/**
 * Calls every action as everyone who should not be able to (SPEC.md 14).
 *
 * The lists come from the files themselves, so an action added later without
 * a check fails here instead of being forgotten.
 */
import { readdirSync } from "node:fs";
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as coordinatorActions from "@/actions/coordinator";
import * as driverActions from "@/actions/driver";
import * as linkActions from "@/actions/link";
import * as noticeActions from "@/actions/notices";
import * as riderActions from "@/actions/rider";
import { signInCoordinator, signInPerson } from "@/lib/auth";
import type { Database } from "@/lib/db";
import { listLandmarks } from "@/lib/landmarks";
import * as rider from "@/lib/rider";
import { people } from "@/lib/schema";
import { getThisSunday, type Sunday } from "@/lib/sundays";
import { seedDatabase } from "@/scripts/seed";
import { TEST_PASSWORD } from "../test-env";
import { everythingIn, shortcuts } from "./helpers";
import { clock, newPhone, pickUp, THURSDAY } from "./phone";
import { closeAppDatabase, createTestDatabase } from "./setup";

vi.mock("next/headers", async () => (await import("./phone")).nextHeaders);
vi.mock("next/cache", () => ({ refresh: () => undefined }));
// What happens after the response has its own tests, in news.test.ts.
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/clock", async () => {
  const { clock } = await import("./phone");
  return { currentTime: () => clock.now };
});

let db: Database;
let pool: Pool;
let sunday: Sunday;
let adasRequest: string;
const { viewerFor, requestOf } = shortcuts(() => db);
const everything = () => everythingIn(db);

beforeAll(async () => {
  ({ db, pool } = await createTestDatabase("actions"));
});
afterAll(async () => {
  await closeAppDatabase();
  await pool.end();
});
beforeEach(async () => {
  clock.now = THURSDAY;
  pickUp(newPhone());
  await seedDatabase(db, THURSDAY);
  // Turns one driver into each kind that must not see anything.
  await db.update(people).set({ driverStatus: "paused" }).where(eq(people.firstName, "Esther"));
  await db.update(people).set({ driverStatus: "declined" }).where(eq(people.firstName, "Ruth"));
  sunday = await getThisSunday();
  adasRequest = await requestOf("Ada");
});

describe("actions called directly", () => {
  it("are all in the lists below", () => {
    const files = readdirSync("actions").sort();
    expect(files).toEqual(["coordinator.ts", "driver.ts", "link.ts", "notices.ts", "rider.ts"]);
    // Open to everyone, because the link itself is the proof. See drivers.test.ts.
    expect(Object.keys(linkActions).sort()).toEqual(["checkLink", "continueWithLink"]);
  });

  /** A form that would do damage if the check were missing. */
  function harmfulForm() {
    const form = new FormData();
    const values = {
      serviceTime: "10:00",
      pickupStart: "09:00",
      pickupEnd: "10:00",
      cutoffTime: "20:00",
      id: adasRequest,
      requestId: adasRequest,
      which: "all",
      told: "on",
      consent: "on",
      confirmed: "yes",
      isCancelled: "on",
      show: "no",
      name: "Invented Place",
      zone: "north",
      firstName: "Zainab",
      lastName: "Invented",
      phone: "7055550199",
      landmarkId: "unsure",
      address: "9 Example Street",
      headcount: "8",
      direction: "both",
      readyFrom: "09:15",
      carSeat: "none",
      adultTravelling: "yes",
      // For the driver actions.
      seats: "7",
      driverId: adasRequest,
      agreed: "on",
      step: "picked-up",
      answer: "no",
      status: "none",
      licence: "on",
      insured: "on",
      private: "on",
    };
    for (const [name, value] of Object.entries(values)) form.set(name, value);
    return form;
  }
  type AnyAction = (first: FormData, second: FormData) => Promise<unknown>;
  /** Some actions take (form) and others (state, form), so both places get one. */
  const call = (action: unknown) => (action as AnyAction)(harmfulForm(), harmfulForm());
  const goesTo = (path: string) => ({ digest: expect.stringContaining(`;${path};`) });

  const guarded = Object.entries(coordinatorActions).filter(([name]) => name !== "signIn");

  it.each(guarded)("%s sends everyone but the coordinator to sign in", async (_, action) => {
    const before = await everything();
    await expect(call(action)).rejects.toMatchObject(goesTo("/board/login"));
    await signInPerson((await viewerFor("Ben")).personId);
    await expect(call(action)).rejects.toMatchObject(goesTo("/board/login"));
    expect(await everything()).toBe(before);
  });

  const driverOnly = Object.entries(driverActions).filter(([name]) => name !== "signUpToDrive");
  it.each(driverOnly)("%s does nothing for anyone but a driver", async (_, action) => {
    const before = await everything();
    await expect(call(action)).rejects.toMatchObject(goesTo("/"));
    for (const name of ["Ada", "Daniel", "Esther", "Ruth", "Ben"]) {
      pickUp(newPhone());
      // Ben is approved, but this phone has not opened his link.
      await signInPerson((await viewerFor(name)).personId, name !== "Ben");
      await expect(call(action), name).rejects.toMatchObject(goesTo("/drive"));
    }
    expect(await everything()).toBe(before);
  });

  const OPEN_TO_ALL = ["requestRide"];
  const riderOnly = Object.entries(riderActions).filter(
    ([name]) => !OPEN_TO_ALL.includes(name),
  );

  it.each(riderOnly)("%s does nothing for someone signed out", async (_, action) => {
    const before = await everything();
    await expect(call(action)).rejects.toMatchObject(goesTo("/"));
    // The coordinator's sign-in is separate and does not make them a rider.
    await signInCoordinator(TEST_PASSWORD, "test");
    const signedIn = await everything();
    await expect(call(action)).rejects.toMatchObject(goesTo("/"));
    expect(await everything()).toBe(signedIn);
    expect(signedIn).not.toBe(before);
  });

  const device = {
    endpoint: "https://fcm.googleapis.com/fcm/send/invented",
    keys: { p256dh: "x".repeat(87), auth: "x".repeat(22) },
  };

  it("change no notifications for someone signed out", async () => {
    const { chooseNotices, askAboutNoticesLater, showCode, enterCode, ...switches } =
      noticeActions;
    const before = await everything();
    for (const action of [chooseNotices, askAboutNoticesLater, showCode]) {
      await expect(call(action)).rejects.toMatchObject(goesTo("/"));
    }
    expect(Object.keys(switches).sort()).toEqual([
      "renewNotices",
      "turnOffNotices",
      "turnOnNotices",
    ]);
    // Being signed in as one does not count as being the other.
    await signInPerson((await viewerFor("Ben")).personId, true);
    expect(await noticeActions.turnOnNotices("coordinator", device)).toBe(false);
    expect(await noticeActions.renewNotices("coordinator", device)).toBe(false);
    pickUp(newPhone());
    for (const who of ["person", "coordinator", "someone" as "person"]) {
      expect(await noticeActions.turnOnNotices(who as "person", device)).toBe(false);
      expect(await noticeActions.renewNotices(who as "person", device)).toBe(false);
      await noticeActions.turnOffNotices(who as "person");
    }
    expect(await enterCode({}, harmfulForm())).toEqual({
      errors: { code: expect.any(String) },
      needsDigits: false,
    });
    expect(await everything()).toBe(before);
  });

  it("refuse a push address that is not a known push service", async () => {
    await signInPerson((await viewerFor("Ada")).personId);
    const before = await everything();
    const elsewhere = { ...device, endpoint: "https://192.168.0.1/admin" };
    expect(await noticeActions.turnOnNotices("person", elsewhere)).toBe(false);
    expect(await everything()).toBe(before);
    expect(await noticeActions.turnOnNotices("person", device)).toBe(true);
  });

  it("stop someone guessing codes", async () => {
    const guess = new FormData();
    guess.set("code", "000000");
    for (let tries = 0; tries < 20; tries++) {
      expect((await noticeActions.enterCode({}, guess)).message).toMatch(/didn’t match/);
    }
    expect((await noticeActions.enterCode({}, guess)).message).toMatch(/Too many tries/);
  });

  it("ignores someone else's request ID in a rider's form", async () => {
    const naomi = await viewerFor("Naomi");
    await signInPerson(naomi.personId);
    await expect(call(riderActions.cancelMyRide)).rejects.toMatchObject(goesTo("/ride"));
    const ada = await rider.getMyRequest(await viewerFor("Ada"), sunday);
    expect(ada?.isCancelled).toBe(false);
    expect((await rider.getMyRequest(naomi, sunday))?.isCancelled).toBe(true);
  });

  it("tells someone guessing links nothing, and stops them after a while", async () => {
    const before = await everything();
    const guess = "x".repeat(43);
    expect(await linkActions.checkLink("short")).toEqual({ status: "bad" });
    expect(await linkActions.checkLink(guess)).toEqual({ status: "bad" });
    for (let tries = 2; tries < 60; tries++) await linkActions.checkLink(guess);
    expect(await linkActions.checkLink(guess)).toEqual({ status: "wait" });
    const form = new FormData();
    form.set("token", guess);
    form.set("digits", "0101");
    expect(await linkActions.continueWithLink({}, form)).toMatchObject({
      message: expect.stringContaining("Too many tries"),
    });
    expect(await everything()).toBe(before);
  });

  it("saves nothing when a program fills in the hidden box", async () => {
    const before = await everything();
    const form = harmfulForm();
    form.set("website", "https://example.org");
    await expect(riderActions.requestRide({}, form)).rejects.toMatchObject(goesTo("/ride"));
    form.set("landmarkId", (await listLandmarks())[0]!.id);
    await expect(driverActions.signUpToDrive({}, form)).rejects.toMatchObject(goesTo("/drive"));
    expect(await everything()).toBe(before);
  });
});
