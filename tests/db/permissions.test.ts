/**
 * Tries everything as everyone who should not be able to (SPEC.md 14).
 *
 * The lists come from the files themselves, so a function added later without
 * a check fails here instead of being forgotten. Actions have their own file.
 */
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NotAllowedError,
  signOutCoordinator,
  type CoordinatorViewer,
  type PersonViewer,
  type Viewer,
} from "@/lib/auth";
import * as board from "@/lib/board";
import type { Database } from "@/lib/db";
import * as drivers from "@/lib/drivers";
import * as landmarks from "@/lib/landmarks";
import * as links from "@/lib/links";
import * as matching from "@/lib/matching";
import { coordinatorLink } from "@/lib/messages";
import * as codes from "@/lib/codes";
import * as peopleData from "@/lib/people";
import * as push from "@/lib/push";
import { cancelRides, changeRequest, saveNewRequest } from "@/lib/requests";
import * as rider from "@/lib/rider";
import * as schema from "@/lib/schema";
import * as sundays from "@/lib/sundays";
import type { RideInput } from "@/lib/validation";
import { seedDatabase } from "@/scripts/seed";
import { everythingIn } from "./helpers";
import { clock, newPhone, pickUp, THURSDAY } from "./phone";
import { closeAppDatabase, createTestDatabase } from "./setup";

vi.mock("next/headers", async () => (await import("./phone")).nextHeaders);
vi.mock("@/lib/clock", async () => {
  const { clock } = await import("./phone");
  return { currentTime: () => clock.now };
});

let db: Database;
let pool: Pool;
let sunday: sundays.Sunday;
let adasRequest: string;
let landmarkId: string;
const { people } = schema;

beforeAll(async () => {
  ({ db, pool } = await createTestDatabase("permissions"));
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
  sunday = await sundays.getThisSunday();
  const request = await rider.getMyRequest(await viewerFor("Ada"), sunday);
  adasRequest = request!.id;
  landmarkId = (await landmarks.listLandmarks())[0]!.id;
});

const coordinator: CoordinatorViewer = { role: "coordinator", sessionId: "test" };
const ride: RideInput = {
  landmarkId: null,
  address: "9 Example Street",
  unit: "",
  headcount: 1,
  direction: "both",
  readyFrom: "09:15",
  carSeat: "none",
  adultTravelling: true,
  note: "",
};
const times = {
  serviceTime: "10:00",
  pickupStart: "09:00",
  pickupEnd: "10:00",
  cutoffTime: "20:00",
};

async function viewerFor(firstName: string): Promise<PersonViewer> {
  const [person] = await db.select().from(people).where(eq(people.firstName, firstName));
  // The most trusted kind of phone, so only the driver checks can refuse it.
  return { role: "person", personId: person!.id, sessionId: "test", isLinked: true };
}

/** Everyone except the coordinator. Ben is the approved driver who has Ada's ride. */
const OTHERS = {
  "signed out": null,
  "the rider herself": "Ada",
  "another rider": "Naomi",
  "a pending driver": "Daniel",
  "a paused driver": "Esther",
  "a declined driver": "Ruth",
  "an approved driver": "Samuel",
  "the driver with the ride": "Ben",
};
const others = Object.entries(OTHERS);

const everything = () => everythingIn(db);

const requestOf = async (firstName: string) =>
  (await rider.getMyRequest(await viewerFor(firstName), sunday))!.id;

/** What only an approved driver may do, on a phone that opened their link. */
const driverCalls: Record<string, (viewer: Viewer) => Promise<unknown>> = {
  getDriverSunday: (viewer) => drivers.getDriverSunday(viewer),
  getAnswer: (viewer) =>
    drivers.getAnswer(viewer, viewer?.role === "person" ? viewer.personId : ""),
  nameRides: (viewer) => drivers.nameRides(viewer, "", [adasRequest]),
  takeRide: async (viewer) =>
    matching.takeRide(viewer, await requestOf("Naomi"), ["to_church"]),
  releaseRide: (viewer) => matching.releaseRide(viewer, adasRequest, ["to_church"]),
  answerOffer: async (viewer) => matching.answerOffer(viewer, await requestOf("Mercy"), true),
  saveProgress: (viewer) => matching.saveProgress(viewer, adasRequest, "picked-up"),
  changeTrip: (viewer) => matching.changeTrip(viewer, adasRequest),
  saveAnswer: (viewer) =>
    matching.saveAnswer(viewer, viewer?.role === "person" ? viewer.personId : "", null),
};

describe("rides for drivers", () => {
  const refused = others.filter(([, name]) => name !== "Samuel" && name !== "Ben");
  it.each(refused)("are refused to %s", async (_, name) => {
    const viewer = name ? await viewerFor(name) : null;
    const before = await everything();
    for (const [call, run] of Object.entries(driverCalls)) {
      await expect(run(viewer), call).rejects.toThrow(NotAllowedError);
    }
    expect(await everything()).toBe(before);
  });

  it("are refused to an approved driver whose phone has not opened the link", async () => {
    const viewer = { ...(await viewerFor("Ben")), isLinked: false };
    const before = await everything();
    for (const [call, run] of Object.entries(driverCalls)) {
      await expect(run(viewer), call).rejects.toThrow(NotAllowedError);
    }
    const summary = await drivers.getDriverSummary(viewer);
    expect(summary).toMatchObject({ ridesTaken: 0, offers: 0, isLinked: false });
    expect(await everything()).toBe(before);
  });

  it("give a pending driver no count and no hint that rides exist", async () => {
    const seen = await drivers.getDriverSummary(await viewerFor("Daniel"));
    expect(seen).toEqual({
      status: "pending",
      isLinked: true,
      answer: null,
      ridesTaken: 0,
      offers: 0,
      hasRidden: false,
      ridesFirst: false,
    });
  });

  it("cannot be touched by a driver who does not have them", async () => {
    const samuel = await viewerFor("Samuel");
    const before = await everything();
    expect(await matching.takeRide(samuel, adasRequest, ["to_church"])).toEqual({
      status: "gone",
    });
    expect(await matching.releaseRide(samuel, adasRequest, ["to_church"])).toBe(false);
    expect(await matching.answerOffer(samuel, await requestOf("Mercy"), true)).toBe(false);
    const [leg] = await db
      .select()
      .from(schema.rideLegs)
      .where(eq(schema.rideLegs.requestId, adasRequest));
    clock.now = new Date("2026-12-27T14:10:00Z");
    await matching.saveProgress(samuel, leg!.id, "picked-up");
    expect(await matching.changeTrip(samuel, leg!.id)).toBe(false);
    const ben = await viewerFor("Ben");
    expect(await drivers.nameRides(samuel, ben.personId, [leg!.id])).toEqual([]);
    expect(await drivers.getAnswer(samuel, ben.personId)).toBeNull();
    await expect(matching.saveAnswer(samuel, ben.personId, null)).rejects.toThrow();
    expect(await everything()).toBe(before);
  });
});

describe("coordinator data", () => {
  const calls: Record<string, (viewer: Viewer) => Promise<unknown>> = {
    getBoard: (viewer) => board.getBoard(viewer, sunday),
    getRequest: (viewer) => board.getRequest(viewer, adasRequest),
    changeAnyRequest: (viewer) => board.changeAnyRequest(viewer, adasRequest, ride),
    cancelAnyRide: (viewer) => board.cancelAnyRide(viewer, adasRequest, "all"),
    openToDrivers: (viewer) => board.openToDrivers(viewer, adasRequest),
    listPeople: (viewer) => board.listPeople(viewer, sunday),
    getPersonForRequest: async (viewer) =>
      board.getPersonForRequest(viewer, (await viewerFor("Joy")).personId),
    addRequest: async (viewer) =>
      board.addRequest(viewer, { personId: (await viewerFor("Grace")).personId }, ride),
    getCars: (viewer) => board.getCars(viewer, sunday),
    findDrivers: (viewer) => board.findDrivers(viewer, adasRequest),
    getPeople: (viewer) => peopleData.getPeople(viewer),
    countNewDrivers: (viewer) => peopleData.countNewDrivers(viewer),
    getPersonPage: async (viewer) =>
      peopleData.getPersonPage(viewer, (await viewerFor("Joy")).personId),
    savePerson: async (viewer) =>
      peopleData.savePerson(viewer, (await viewerFor("Joy")).personId, {
        firstName: "Changed",
        lastName: "Invented",
        phone: "+17055550199",
        landmarkId: null,
      }),
    createLink: async (viewer) =>
      links.createLink(viewer, (await viewerFor("Daniel")).personId, true),
    setDriverStatus: async (viewer) =>
      links.setDriverStatus(viewer, (await viewerFor("Samuel")).personId, "paused"),
    offerRide: async (viewer) =>
      matching.offerRide(
        viewer,
        await requestOf("Naomi"),
        (await viewerFor("Tunde")).personId,
        ["to_church"],
        true,
      ),
    takeDriverOff: (viewer) => matching.takeDriverOff(viewer, adasRequest, "to_church"),
    getSundayForBoard: (viewer) => sundays.getSundayForBoard(viewer, undefined),
    getSettings: (viewer) => sundays.getSettings(viewer),
    saveDefaultTimes: (viewer) => sundays.saveDefaultTimes(viewer, times),
    saveSunday: (viewer) =>
      sundays.saveSunday(viewer, sunday.id, { ...times, notice: "", isCancelled: true }, true),
    peopleToTell: (viewer) => sundays.peopleToTell(viewer, sunday.id),
    peopleWithNotices: (viewer) => push.peopleWithNotices(viewer),
    listAllLandmarks: (viewer) => landmarks.listAllLandmarks(viewer),
    saveLandmark: (viewer) =>
      landmarks.saveLandmark(viewer, null, { name: "Invented Place", zone: "north" }),
    setLandmarkShown: (viewer) => landmarks.setLandmarkShown(viewer, landmarkId, false),
    moveLandmark: (viewer) => landmarks.moveLandmark(viewer, landmarkId, 1),
    addStarterLandmarks: (viewer) => landmarks.addStarterLandmarks(viewer),
  };

  it("has a test for every function", () => {
    // Open to everyone: these hold nothing personal, or the link is the proof.
    const open = [
      "listLandmarks",
      "getThisSunday",
      "appAddress",
      "previewLink",
      "openLink",
      // Plain helpers and checks that touch no data of their own.
      "isToday",
      "toCar",
      "ridesInCar",
      "isApprovedDriver",
      "requireDriver",
      // Called inside setDriverStatus, after its own check.
      "releaseEverything",
      // Called only by the scheduled job, which checks its own secret.
      "prepareNextSunday",
      // Sends what lib/notices.ts decided. No page or action can reach them.
      "deliver",
      "pushMessage",
      // For anyone signed in, about their own phone only. Tested below.
      ...OWN_PHONE,
      ...Object.keys(driverCalls),
    ];
    const functions = Object.entries({
      ...board,
      ...landmarks,
      ...sundays,
      ...peopleData,
      ...links,
      ...matching,
      ...push,
    })
      .filter(([name, value]) => typeof value === "function" && !open.includes(name))
      .map(([name]) => name);
    expect(Object.keys(calls).sort()).toEqual(functions.sort());
  });

  it.each(others)("is refused to %s", async (_, name) => {
    const viewer = name ? await viewerFor(name) : null;
    const before = await everything();
    for (const [call, run] of Object.entries(calls)) {
      await expect(run(viewer), call).rejects.toThrow(NotAllowedError);
    }
    await expect(signOutCoordinator(viewer, true)).rejects.toThrow(NotAllowedError);
    expect(await everything()).toBe(before);
  });

  it("works for the coordinator", async () => {
    for (const [call, run] of Object.entries(calls)) {
      await expect(run(coordinator), call).resolves.not.toThrow();
    }
  });
});

const OWN_PHONE = [
  "saveDevice",
  "renewDevice",
  "forgetDevice",
  "getNoticeSettings",
  "saveNoticeChoice",
];

it("keeps notifications and codes from anyone signed out", async () => {
  const device = { endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "", auth: "" } };
  const before = await everything();
  await expect(push.saveDevice(null, device)).rejects.toThrow(NotAllowedError);
  await expect(push.renewDevice(null, device)).rejects.toThrow(NotAllowedError);
  await expect(push.forgetDevice(null)).rejects.toThrow(NotAllowedError);
  await expect(push.getNoticeSettings(null)).rejects.toThrow(NotAllowedError);
  for (const viewer of [null, coordinator]) {
    await expect(push.saveNoticeChoice(viewer, "not-now")).rejects.toThrow(NotAllowedError);
    await expect(codes.createCode(viewer)).rejects.toThrow(NotAllowedError);
  }
  expect(await everything()).toBe(before);
});

describe("a rider's own request", () => {
  const strangers = others.filter(([, name]) => name !== "Ada");
  it.each(strangers)("cannot be read or changed by %s", async (_, name) => {
    const before = await everything();
    const joy = await viewerFor("Joy");
    if (!name) {
      await expect(rider.answersOf(null, adasRequest)).rejects.toThrow(NotAllowedError);
      await expect(changeRequest(null, adasRequest, sunday, ride)).rejects.toThrow();
      await expect(cancelRides(null, adasRequest, "all")).rejects.toThrow();
      await expect(rider.getMyRequest(null, sunday)).rejects.toThrow(NotAllowedError);
      await expect(rider.getRiderHome(null, sunday)).rejects.toThrow(NotAllowedError);
      await expect(rider.getMyDetails(null)).rejects.toThrow(NotAllowedError);
      await expect(saveNewRequest(null, joy.personId, sunday, ride)).rejects.toThrow();
    } else {
      const viewer = await viewerFor(name);
      // The same answers as for a request that does not exist.
      expect(await rider.answersOf(viewer, adasRequest)).toBeNull();
      expect(await changeRequest(viewer, adasRequest, sunday, ride)).toEqual({
        status: "not-found",
      });
      expect(await cancelRides(viewer, adasRequest, "all")).toBe(false);
      await expect(rider.usualAnswers(viewer, joy.personId)).rejects.toThrow(NotAllowedError);
      await expect(saveNewRequest(viewer, joy.personId, sunday, ride)).rejects.toThrow();
      const seen = JSON.stringify([
        await rider.getMyRequest(viewer, sunday),
        await rider.getRiderHome(viewer, sunday),
        await rider.getMyDetails(viewer),
      ]);
      expect(seen).not.toMatch(/Ada|0111|1 Example Street"/);
    }
    expect(await everything()).toBe(before);
  });
});

it("gives the coordinator's number only to people who have signed up", async () => {
  expect(() => coordinatorLink(null, "Hello")).toThrow(NotAllowedError);
  expect(coordinatorLink(await viewerFor("Ada"), "Hello & hi")).toBe(
    "https://wa.me/17055550100?text=Hello%20%26%20hi",
  );
});
