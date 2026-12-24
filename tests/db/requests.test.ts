/** Requests, sharing a phone, signing in and Sundays, on a real Postgres. */
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearActivePerson,
  findViewer,
  getCoordinator,
  getPerson,
  rememberedPeople,
  signInCoordinator,
  signInPerson,
  signOutCoordinator,
  signOutPerson,
  switchPerson,
  type CoordinatorViewer,
  type PersonViewer,
} from "@/lib/auth";
import { addRequest, getBoard, getRequest, openToDrivers } from "@/lib/board";
import { decryptText } from "@/lib/crypto";
import type { Database } from "@/lib/db";
import { startPasswordTry, tooMany } from "@/lib/rate-limit";
import {
  cancelRides,
  changeRequest,
  saveNewPersonAndRequest,
  saveNewRequest,
} from "@/lib/requests";
import {
  answersOf,
  getMyRequest,
  getRiderHome,
  repeatUsualRide,
  skipThisSunday,
} from "@/lib/rider";
import * as schema from "@/lib/schema";
import { getThisSunday, peopleToTell, saveSunday } from "@/lib/sundays";
import type { RideInput } from "@/lib/validation";
import { seedDatabase } from "@/scripts/seed";
import { TEST_PASSWORD } from "../test-env";
import { clock, newPhone, pickUp, SATURDAY_NIGHT, THURSDAY } from "./phone";
import { closeAppDatabase, createTestDatabase } from "./setup";

vi.mock("next/headers", async () => (await import("./phone")).nextHeaders);
vi.mock("@/lib/clock", async () => {
  const { clock } = await import("./phone");
  return { currentTime: () => clock.now };
});

let db: Database;
let pool: Pool;
const { people, rideLegs, rideRequests, services, sessions } = schema;

beforeAll(async () => {
  ({ db, pool } = await createTestDatabase("requests"));
});
afterAll(async () => {
  await closeAppDatabase();
  await pool.end();
});
beforeEach(async () => {
  clock.now = THURSDAY;
  pickUp(newPhone());
  await seedDatabase(db, THURSDAY);
});

const coordinator: CoordinatorViewer = { role: "coordinator", sessionId: "test" };
const ada = { firstName: "Zainab", lastName: "Invented", phone: "+17055550199" };
const ride: RideInput = {
  landmarkId: null,
  address: "9 Example Street",
  unit: "Unit 4",
  headcount: 2,
  direction: "both",
  readyFrom: "09:15",
  carSeat: "none",
  adultTravelling: true,
  note: "Blue door",
};

async function viewerFor(firstName: string): Promise<PersonViewer> {
  const [person] = await db.select().from(people).where(eq(people.firstName, firstName));
  if (!person) throw new Error(`No ${firstName}`);
  return { role: "person", personId: person.id, sessionId: "test", isLinked: true };
}
async function newRider(input: Partial<RideInput> = {}) {
  const result = await saveNewPersonAndRequest(null, ada, await getThisSunday(), {
    ...ride,
    ...input,
  });
  if (!result.personId) throw new Error(`Not saved: ${JSON.stringify(result)}`);
  return {
    role: "person",
    personId: result.personId,
    sessionId: "test",
    isLinked: false,
  } as const;
}
const myRequest = async (viewer: PersonViewer) => {
  const request = await getMyRequest(viewer, await getThisSunday());
  if (!request) throw new Error("No request");
  return request;
};
const statuses = async (viewer: PersonViewer) =>
  Object.fromEntries((await myRequest(viewer)).legs.map((leg) => [leg.direction, leg.status]));

describe("asking for a ride", () => {
  it("saves a new rider, encrypted, with one ride each way", async () => {
    const viewer = await newRider();
    expect(await statuses(viewer)).toEqual({ to_church: "open", from_church: "open" });
    const [row] = await db.select().from(people).where(eq(people.id, viewer.personId));
    expect(row?.phoneEncrypted).not.toContain("0199");
    expect(decryptText(row!.phoneEncrypted!, "person.phone")).toBe("+17055550199");
    const { id } = await myRequest(viewer);
    expect(await answersOf(viewer, id)).toMatchObject({
      address: "9 Example Street",
      unit: "Unit 4",
      note: "Blue door",
    });
  });

  it("holds late requests and requests with no adult", async () => {
    const child = await newRider({ adultTravelling: false });
    expect(await statuses(child)).toEqual({ to_church: "held", from_church: "held" });
    clock.now = SATURDAY_NIGHT;
    const late = await newRider();
    expect(await statuses(late)).toEqual({ to_church: "held", from_church: "held" });
  });

  it("refuses times outside the window and rides that have gone", async () => {
    const sunday = await getThisSunday();
    expect(
      await saveNewPersonAndRequest(null, ada, sunday, { ...ride, readyFrom: "07:00" }),
    ).toMatchObject({ status: "invalid", errors: { readyFrom: expect.any(String) } });
    clock.now = new Date("2026-12-27T16:00:00Z");
    expect(await saveNewPersonAndRequest(null, ada, sunday, ride)).toMatchObject({
      status: "invalid",
      errors: { direction: expect.stringContaining("ride home") },
    });
    const home = await newRider({ direction: "from_church" });
    expect(await statuses(home)).toEqual({ from_church: "held" });
  });

  it("makes one request when someone taps twice at once", async () => {
    const viewer = await viewerFor("Esther");
    const sunday = await getThisSunday();
    const results = await Promise.all(
      [1, 2, 3].map(() => saveNewRequest(viewer, viewer.personId, sunday, ride)),
    );
    expect(results.every((result) => result.status === "saved")).toBe(true);
    const mine = and(
      eq(rideRequests.personId, viewer.personId),
      isNull(rideRequests.cancelledAt),
    );
    expect(await db.$count(rideRequests, mine)).toBe(1);
  });

  it("never touches or mentions an existing person with the same number", async () => {
    const sunday = await getThisSunday();
    const before = await viewerFor("Ada");
    const result = await saveNewPersonAndRequest(
      null,
      { ...ada, phone: "+17055550111" },
      sunday,
      ride,
    );
    expect(Object.keys(result).sort()).toEqual(["personId", "status"]);
    expect(result.personId).not.toBe(before.personId);
    const row = (await getBoard(coordinator, sunday)).find(({ name }) =>
      name.startsWith("Zainab"),
    );
    expect(row?.samePhoneAs).toEqual(["Ada Example"]);
  });
});

describe("returning riders", () => {
  it("repeats in one step, without the old note", async () => {
    const viewer = await newRider();
    clock.now = new Date("2026-12-31T17:00:00Z");
    const next = await getThisSunday();
    expect(next.date).toBe("2027-01-03");
    expect((await getRiderHome(viewer, next)).usual).toEqual({
      headcount: 2,
      direction: "both",
      adultTravelling: true,
      readyFrom: "09:15",
      landmarkName: null,
    });
    expect(await repeatUsualRide(viewer)).toBe(true);
    const { id } = await myRequest(viewer);
    expect(await answersOf(viewer, id)).toMatchObject({ ...ride, note: "" });
  });

  it("asks again when the usual time does not fit that Sunday", async () => {
    const viewer = await newRider();
    clock.now = new Date("2026-12-31T17:00:00Z");
    const next = await getThisSunday();
    await db
      .update(services)
      .set({ serviceTime: "08:00", pickupStart: "07:00", pickupEnd: "08:00" })
      .where(eq(services.id, next.id));
    expect(await repeatUsualRide(viewer)).toBe(false);
  });

  it("remembers 'Not this week' until they ask", async () => {
    const viewer = await viewerFor("Esther");
    const sunday = await getThisSunday();
    await skipThisSunday(viewer);
    await skipThisSunday(viewer);
    expect((await getRiderHome(viewer, sunday)).skipped).toBe(true);
    await saveNewRequest(viewer, viewer.personId, sunday, ride);
    expect((await getRiderHome(viewer, sunday)).skipped).toBe(false);
  });
});

describe("changing a ride", () => {
  const change = async (viewer: PersonViewer, input: Partial<RideInput>) => {
    const { id } = await myRequest(viewer);
    const answers = await answersOf(viewer, id);
    return changeRequest(viewer, id, await getThisSunday(), {
      ...ride,
      ...answers!,
      ...input,
    });
  };

  it("adds and removes directions, and can ask for a cancelled one again", async () => {
    const viewer = await newRider();
    await change(viewer, { direction: "to_church" });
    expect(await statuses(viewer)).toEqual({ to_church: "open", from_church: "cancelled" });
    await change(viewer, { direction: "both" });
    expect(await statuses(viewer)).toEqual({ to_church: "open", from_church: "open" });
  });

  it("keeps an early ride open after the cutoff, but holds a newly added one", async () => {
    const viewer = await newRider({ direction: "to_church" });
    clock.now = SATURDAY_NIGHT;
    await change(viewer, { direction: "both" });
    expect(await statuses(viewer)).toEqual({ to_church: "open", from_church: "held" });
  });

  // Ben has 4 seats: Ada's 2 and Joy's 1 go to church, so 1 is left.
  it("lets a confirmed group grow while there is room", async () => {
    const viewer = await viewerFor("Ada");
    expect(await change(viewer, { headcount: 3 })).toEqual({ status: "saved" });
    expect((await myRequest(viewer)).headcount).toBe(3);
    expect(await statuses(viewer)).toEqual({
      to_church: "confirmed",
      from_church: "confirmed",
    });
  });

  it("keeps the original booking when more people do not fit", async () => {
    const viewer = await viewerFor("Ada");
    expect(await change(viewer, { headcount: 5, address: "77 Other Street" })).toEqual({
      status: "no-room",
      extraPeople: 2,
    });
    const { id, headcount } = await myRequest(viewer);
    expect(headcount).toBe(2);
    expect((await answersOf(viewer, id))?.address).toBe("1 Example Street");
  });

  it("does not let two groups grow into the same last seat", async () => {
    const [adaViewer, joy] = [await viewerFor("Ada"), await viewerFor("Joy")];
    const results = await Promise.all([
      change(adaViewer, { headcount: 3 }),
      change(joy, { headcount: 2 }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["no-room", "saved"]);
  });

  it("goes back to the coordinator when no adult is travelling, even with a driver", async () => {
    const viewer = await viewerFor("Ada");
    await change(viewer, { adultTravelling: false });
    expect(await statuses(viewer)).toEqual({ to_church: "held", from_church: "held" });
    const { id, legs } = await myRequest(viewer);
    expect(legs.some((leg) => leg.driver)).toBe(false);
    // Saying yes again does not skip the coordinator.
    await change(viewer, { adultTravelling: true });
    expect(await statuses(viewer)).toEqual({ to_church: "held", from_church: "held" });
    await openToDrivers(coordinator, id);
    expect(await statuses(viewer)).toEqual({ to_church: "open", from_church: "open" });
  });

  it("cannot change or cancel a ride that has started", async () => {
    const viewer = await viewerFor("Ada");
    const { id } = await myRequest(viewer);
    await db
      .update(rideLegs)
      .set({ status: "picked_up" })
      .where(and(eq(rideLegs.requestId, id), eq(rideLegs.direction, "to_church")));
    expect(await change(viewer, { headcount: 1 })).toMatchObject({ status: "invalid" });
    await cancelRides(viewer, id, "all");
    expect(await statuses(viewer)).toEqual({
      to_church: "picked_up",
      from_church: "cancelled",
    });
  });

  it("cancels everything, and lets them ask again", async () => {
    const viewer = await viewerFor("Ada");
    await cancelRides(viewer, (await myRequest(viewer)).id, "all");
    expect((await myRequest(viewer)).isCancelled).toBe(true);
    await saveNewRequest(viewer, viewer.personId, await getThisSunday(), ride);
    expect((await myRequest(viewer)).isCancelled).toBe(false);
  });
});

describe("what a rider sees of their driver", () => {
  it("shows a confirmed driver, but never one who was only offered the ride", async () => {
    const joy = await myRequest(await viewerFor("Joy"));
    expect(joy.legs[0]?.driver).toEqual({ firstName: "Ben", phone: "+17055550101" });
    const mercy = await myRequest(await viewerFor("Mercy"));
    expect(mercy.legs[0]).toMatchObject({ status: "offered", driver: undefined });
    expect(JSON.stringify(mercy)).not.toMatch(/Grace|0102/);
  });
});

describe("sharing a phone", () => {
  it("remembers four people, switches between them, and forgets the oldest", async () => {
    const names = ["Ada", "Joy", "Peter", "Mercy", "David"];
    for (const name of names) await signInPerson((await viewerFor(name)).personId);
    const known = await rememberedPeople();
    expect(known.map((person) => person.firstName)).toEqual(["David", "Joy", "Mercy", "Peter"]);
    expect(known.find((person) => person.isActive)?.firstName).toBe("David");
    expect(await db.$count(sessions)).toBe(4);

    const joy = known.find((person) => person.firstName === "Joy")!;
    await switchPerson(joy.sessionId);
    expect((await getPerson())?.personId).toBe((await viewerFor("Joy")).personId);

    await clearActivePerson();
    expect(await getPerson()).toBeNull();
    expect(await rememberedPeople()).toHaveLength(4);

    await switchPerson(joy.sessionId);
    await signOutPerson(await getPerson());
    expect(await getPerson()).toBeNull();
    expect((await rememberedPeople()).map((person) => person.firstName)).not.toContain("Joy");
  });

  it("cannot switch to someone signed in on another phone", async () => {
    const [adasPhone, strangersPhone] = [newPhone(), newPhone()];
    pickUp(adasPhone);
    await signInPerson((await viewerFor("Ada")).personId);
    const adasSession = (await getPerson())!.sessionId;
    pickUp(strangersPhone);
    await signInPerson((await viewerFor("Joy")).personId);
    await switchPerson(adasSession);
    expect((await getPerson())?.personId).toBe((await viewerFor("Joy")).personId);
  });

  it("lasts 180 days from the last visit", async () => {
    await signInPerson((await viewerFor("Ada")).personId);
    const later = (days: number) => new Date(THURSDAY.getTime() + days * 86_400_000);
    clock.now = later(179);
    expect(await getPerson()).not.toBeNull();
    clock.now = later(179 + 179);
    expect(await getPerson()).not.toBeNull();
    clock.now = later(179 + 179 + 181);
    expect(await getPerson()).toBeNull();
  });
});

describe("coordinator sign-in", () => {
  it("accepts the password for 12 hours, and a password change ends it", async () => {
    expect(await signInCoordinator("wrong", "a")).toBe("wrong");
    expect(await getCoordinator()).toBeNull();
    expect(await signInCoordinator(TEST_PASSWORD, "a")).toBe("ok");
    expect(await getCoordinator()).not.toBeNull();

    await db.update(sessions).set({ passwordFingerprint: "older password" });
    expect(await getCoordinator()).toBeNull();
    await signInCoordinator(TEST_PASSWORD, "a");
    clock.now = new Date(THURSDAY.getTime() + 12 * 3_600_000 + 1000);
    expect(await getCoordinator()).toBeNull();
  });

  it("signs out every coordinator device but no riders", async () => {
    const [first, second] = [newPhone(), newPhone()];
    pickUp(first);
    await signInCoordinator(TEST_PASSWORD, "a");
    pickUp(second);
    await signInCoordinator(TEST_PASSWORD, "a");
    await signInPerson((await viewerFor("Ada")).personId);
    await signOutCoordinator(await getCoordinator(), true);
    pickUp(first);
    expect(await getCoordinator()).toBeNull();
    pickUp(second);
    expect(await getPerson()).not.toBeNull();
  });

  it("does not accept a rider's token as a coordinator's", async () => {
    const phone = newPhone();
    pickUp(phone);
    await signInPerson((await viewerFor("Ada")).personId);
    const token = [...phone.values()][0]!.value;
    expect(await findViewer(token, "person")).not.toBeNull();
    expect(await findViewer(token, "coordinator")).toBeNull();
  });

  it("slows down guesses, even ones sent at the same moment", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => startPasswordTry("attacker")),
    );
    expect(results.filter((wait) => wait === 0)).toHaveLength(5);
    expect(Math.max(...results)).toBe(10);
    clock.now = new Date(THURSDAY.getTime() + 11_000);
    expect(await startPasswordTry("attacker")).toBe(0);
    expect(await startPasswordTry("attacker")).toBe(30);
  });

  it("never makes the coordinator wait because of someone else's guesses", async () => {
    for (let i = 0; i < 40; i++) await startPasswordTry(`attacker ${i}`);
    expect(await signInCoordinator(TEST_PASSWORD, "coordinator")).toBe("ok");
    expect(await startPasswordTry("attacker 1")).toBeGreaterThan(0);
  });

  it("counts tries in the hour, however many arrive together", async () => {
    const over = await Promise.all(Array.from({ length: 10 }, () => tooMany("test", "x", 6)));
    expect(over.filter(Boolean)).toHaveLength(4);
    clock.now = new Date(THURSDAY.getTime() + 3_600_000);
    expect(await tooMany("test", "x", 6)).toBe(false);
  });
});

describe("Sundays", () => {
  it("are created once when several people arrive together", async () => {
    clock.now = new Date("2027-01-14T17:00:00Z");
    const found = await Promise.all(Array.from({ length: 8 }, getThisSunday));
    expect(new Set(found.map((sunday) => sunday.id)).size).toBe(1);
    expect(found[0]).toMatchObject({ date: "2027-01-17", serviceTime: "10:00" });
    expect(await db.$count(services, eq(services.serviceDate, "2027-01-17"))).toBe(1);
  });

  const times = {
    serviceTime: "10:00",
    pickupStart: "09:00",
    pickupEnd: "10:00",
    cutoffTime: "20:00",
    notice: "",
    isCancelled: false,
  };

  it("warn before a new window leaves someone out", async () => {
    const { id } = await getThisSunday();
    const early = { ...times, serviceTime: "09:30", pickupStart: "08:30", pickupEnd: "09:15" };
    const first = await saveSunday(coordinator, id, early, false);
    expect(first).toMatchObject({ saved: false, warning: expect.stringMatching(/ready time/) });
    expect((await getThisSunday()).serviceTime).toBe("10:00");
    expect(await saveSunday(coordinator, id, early, true)).toEqual({ saved: true });
    expect((await getThisSunday()).serviceTime).toBe("09:30");
  });

  it("cancel every ride after a warning, and list who to tell", async () => {
    const sunday = await getThisSunday();
    // This rider cancelled on their own, so they do not need telling.
    const viewer = await viewerFor("Ada");
    await cancelRides(viewer, (await myRequest(viewer)).id, "all");
    clock.now = new Date(THURSDAY.getTime() + 60_000);

    const cancelled = { ...times, isCancelled: true };
    expect(await saveSunday(coordinator, sunday.id, cancelled, false)).toMatchObject({
      saved: false,
      warning: expect.stringContaining("14 requests"),
    });
    await saveSunday(coordinator, sunday.id, cancelled, true);
    expect(await db.$count(rideLegs, sql`status <> 'cancelled'`)).toBe(0);
    const names = (await peopleToTell(coordinator, sunday.id)).map((person) => person.name);
    expect(names).toHaveLength(14);
    expect(names).not.toContain("Ada Example");
    expect(
      await saveNewRequest(viewer, viewer.personId, await getThisSunday(), ride),
    ).toMatchObject({ status: "invalid" });
  });

  it("leave no ride behind when a request and a cancellation meet", async () => {
    const sunday = await getThisSunday();
    const viewer = await viewerFor("Esther");
    await Promise.all([
      saveSunday(coordinator, sunday.id, { ...times, isCancelled: true }, true),
      saveNewRequest(viewer, viewer.personId, sunday, ride),
    ]);
    expect(await db.$count(rideRequests, isNull(rideRequests.cancelledAt))).toBe(0);
  });
});

describe("requests the coordinator adds", () => {
  it("open straight away after the cutoff, unless no adult is travelling", async () => {
    clock.now = SATURDAY_NIGHT;
    const esther = await viewerFor("Esther");
    await addRequest(coordinator, { personId: esther.personId }, ride);
    expect(await statuses(esther)).toEqual({ to_church: "open", from_church: "open" });

    await addRequest(coordinator, { person: ada }, { ...ride, adultTravelling: false });
    const board = await getBoard(coordinator, await getThisSunday());
    const added = board.find((request) => request.name === "Zainab Invented")!;
    expect(added.legs.map((leg) => leg.status)).toEqual(["held", "held"]);
    expect(added.addedByCoordinator).toBe(true);
    const full = await getRequest(coordinator, added.id);
    expect(full).toMatchObject({
      shownPhone: "705-555-0199",
      fullAddress: "9 Example Street, Unit 4",
    });
    const [person] = await db.select().from(people).where(eq(people.firstName, "Zainab"));
    expect(person?.consentedAt).toBeNull();
  });
});
