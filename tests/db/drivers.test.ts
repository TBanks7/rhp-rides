/** Drivers: signing up, private links and what each driver may see, on a real Postgres. */
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPerson, signInPerson } from "@/lib/auth";
import { findDrivers, getBoard, getCars } from "@/lib/board";
import { hashToken } from "@/lib/crypto";
import type { Database } from "@/lib/db";
import {
  getDriverSummary,
  getDriverSunday,
  signUpAsDriver,
  signUpNewDriver,
} from "@/lib/drivers";
import { createLink, openLink, previewLink, setDriverStatus } from "@/lib/links";
import { releaseRide, saveAnswer, takeRide } from "@/lib/matching";
import { getPeople, getPersonPage, savePerson } from "@/lib/people";
import { getMyRequest } from "@/lib/rider";
import * as schema from "@/lib/schema";
import { getThisSunday } from "@/lib/sundays";
import { seedDatabase } from "@/scripts/seed";
import { coordinator, shortcuts } from "./helpers";
import { clock, newPhone, pickUp, THURSDAY } from "./phone";
import { closeAppDatabase, createTestDatabase } from "./setup";

vi.mock("next/headers", async () => (await import("./phone")).nextHeaders);
vi.mock("@/lib/clock", async () => {
  const { clock } = await import("./phone");
  return { currentTime: () => clock.now };
});

let db: Database;
let pool: Pool;
const { people, rideLegs, sessions } = schema;

beforeAll(async () => {
  ({ db, pool } = await createTestDatabase("drivers"));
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

const wade = { firstName: "Wade", lastName: "Invented", phone: "+17055550190" };
const { personNamed, viewerFor, requestOf, legsOf, statusesOf, landmarkId, yes, change } =
  shortcuts(() => db);

describe("signing up to drive", () => {
  const input = async () => ({
    landmarkId: await landmarkId("Severn Court"),
    seats: 3,
    licence: "on" as const,
    insured: "on" as const,
    private: "on" as const,
  });

  it("waits for the coordinator, and says nothing about a known phone number", async () => {
    // Ben's own number: someone typing it must not become Ben (11.6).
    const id = await signUpNewDriver({ ...wade, phone: "+17055550101" }, await input());
    const ben = await personNamed("Ben");
    expect(id).not.toBe(ben.id);
    const page = await getPersonPage(coordinator, id);
    expect(page).toMatchObject({ status: "pending", hasAgreed: true, usualSeats: 3 });
    expect(page?.samePhoneAs).toEqual(["Ben Sample"]);
  });

  it("keeps a known rider as one person, once", async () => {
    const ada = await viewerFor("Ada");
    await signUpAsDriver(ada, await input());
    expect((await personNamed("Ada")).driverStatus).toBe("pending");
    await setDriverStatus(coordinator, ada.personId, "declined");
    // Signing up again cannot undo being declined.
    await signUpAsDriver(ada, await input());
    expect((await personNamed("Ada")).driverStatus).toBe("declined");
    const riders = (await getPeople(coordinator)).filter((person) => person.isRider);
    expect(riders.map((person) => person.name)).toContain("Ada Example");
  });
});

describe("private links", () => {
  const tokenFor = async (firstName: string, approve = false) => {
    const link = await createLink(coordinator, (await personNamed(firstName)).id, approve);
    return link!.url.split("#")[1]!;
  };

  it("approves a driver, and keeps only the link's hash", async () => {
    const daniel = await personNamed("Daniel");
    const link = await createLink(coordinator, daniel.id, true);
    expect(link?.url).toMatch(/\/go#[\w-]{43}$/);
    expect(decodeURIComponent(link!.whatsappHref)).toContain(link!.url);
    const token = link!.url.split("#")[1]!;
    const saved = await personNamed("Daniel");
    expect(saved).toMatchObject({
      driverStatus: "approved",
      linkTokenHash: hashToken(token),
    });
    expect(JSON.stringify(saved)).not.toContain(token);
    // A second tap must not end the link that was just sent.
    expect(await createLink(coordinator, daniel.id, true)).toBeNull();
    expect((await personNamed("Daniel")).linkTokenHash).toBe(hashToken(token));
  });

  it("never approves a rider who has not signed up to drive", async () => {
    expect(await createLink(coordinator, (await personNamed("Joy")).id, true)).toBeNull();
    expect((await personNamed("Joy")).driverStatus).toBe("none");
  });

  it("asks a driver's new phone for four digits before signing it in", async () => {
    const token = await tokenFor("Ben");
    expect(await previewLink(token)).toEqual({
      status: "ok",
      firstName: "Ben",
      needsDigits: true,
    });
    expect(await getPerson()).toBeNull();
    expect(await openLink(token, "9999")).toEqual({ status: "wrong-digits", triesLeft: 4 });
    expect(await getPerson()).toBeNull();
    expect(await openLink(token, "0101")).toEqual({ status: "ok", isDriver: true });
    expect(await getPerson()).toMatchObject({ isLinked: true });
    // A good answer forgives the earlier mistakes, and the link keeps working.
    expect((await personNamed("Ben")).linkFailedAttempts).toBe(0);
    pickUp(newPhone());
    expect(await openLink(token, "0101")).toMatchObject({ status: "ok" });
  });

  it("stops after five wrong tries, even all at once, until there is a new link", async () => {
    const token = await tokenFor("Ben");
    const guesses = await Promise.all(
      Array.from({ length: 12 }, (_, index) => openLink(token, String(2000 + index))),
    );
    expect(guesses.filter((guess) => guess.status === "wrong-digits")).toHaveLength(4);
    expect(await openLink(token, "0101")).toEqual({ status: "bad" });
    expect(await previewLink(token)).toEqual({ status: "bad" });
    expect(await openLink(await tokenFor("Ben"), "0101")).toMatchObject({ status: "ok" });
  });

  it("proves the number of someone already signed in, without digits", async () => {
    const daniel = await personNamed("Daniel");
    await signInPerson(daniel.id);
    expect(await getPerson()).toMatchObject({ isLinked: false });
    const token = await tokenFor("Daniel", true);
    // Approval signs nobody out.
    expect(await getPerson()).not.toBeNull();
    expect(await previewLink(token)).toMatchObject({ needsDigits: false });
    expect(await openLink(token, "")).toEqual({ status: "ok", isDriver: true });
    expect(await getPerson()).toMatchObject({ personId: daniel.id, isLinked: true });
    expect(
      await db.select().from(sessions).where(eq(sessions.personId, daniel.id)),
    ).toHaveLength(1);
  });

  it("signs in a rider with one tap, but does not count as proof for driving later", async () => {
    const token = await tokenFor("Ada");
    expect(await previewLink(token)).toMatchObject({ needsDigits: false });
    expect(await openLink(token, "")).toEqual({ status: "ok", isDriver: false });
    expect(await getPerson()).toMatchObject({ isLinked: false });
  });

  it("ends the old link and every session when it is replaced", async () => {
    const old = await tokenFor("Ben");
    await openLink(old, "0101");
    const fresh = await tokenFor("Ben");
    expect(await getPerson()).toBeNull();
    expect(await openLink(old, "0101")).toEqual({ status: "bad" });
    expect(await openLink(fresh, "0101")).toMatchObject({ status: "ok" });
  });

  it("changes no ride when a link is opened", async () => {
    const before = await db.select().from(rideLegs);
    const token = await tokenFor("Grace");
    await previewLink(token);
    await openLink(token, "0102");
    expect(await db.select().from(rideLegs)).toEqual(before);
  });
});

describe("what a driver sees", () => {
  it("shows open rides nearest first, without names, phones or notes", async () => {
    const samuel = await viewerFor("Samuel");
    const { open } = await getDriverSunday(samuel);
    const seen = JSON.stringify(open);
    expect(seen).toContain("8 Example Street");
    expect(seen).not.toMatch(/Hannah|Naomi|Lola|side door|phone|5550/);
    // Portage Place is where Samuel starts, and Trent University is in the same zone.
    expect(open[0]).toMatchObject({ landmarkName: "Portage Place", distance: "same" });
    const order = ["same", "near", "elsewhere"];
    const distances = open
      .filter((ride) => !ride.reason)
      .map((ride) => order.indexOf(ride.distance));
    expect(distances).toEqual(distances.toSorted());
    // Held rides, taken rides and people without an adult are not on the list.
    const near = open.map((ride) => ride.landmarkName);
    expect(near).not.toContain("Peterborough Regional Health Centre");
    expect(near).not.toContain("Peterborough Memorial Centre");
  });

  it("puts rides that don't fit last, with the reason", async () => {
    const ruth = await viewerFor("Ruth");
    const { open } = await getDriverSunday(ruth);
    const hannah = open.find((ride) => ride.headcount === 4);
    // Ruth has two seats, and Femi is in one of them.
    expect(hannah).toMatchObject({ fits: [], reason: "Needs 4 seats, you have 1" });
    const miriam = open.find((ride) => ride.landmarkName === null);
    expect(miriam?.reason).toBe("You’re not driving to church this Sunday");
    const firstRefused = open.findIndex((ride) => ride.reason);
    expect(open.slice(firstRefused).every((ride) => ride.reason)).toBe(true);
  });

  it("lets a driver browse before answering, but not take", async () => {
    const esther = await viewerFor("Esther");
    const { open, said } = await getDriverSunday(esther);
    expect(said).toBeNull();
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((ride) => ride.reason === null)).toBe(true);
    expect(await takeRide(esther, await requestOf("Naomi"), ["to_church"])).toEqual({
      status: "not-driving",
    });
  });

  it("gives the details when a ride is taken and hides them again when it is given back", async () => {
    const samuel = await viewerFor("Samuel");
    const naomi = await requestOf("Naomi");
    expect(await takeRide(samuel, naomi, ["to_church", "from_church"])).toEqual({
      status: "taken",
    });
    const taken = await getDriverSunday(samuel);
    expect(taken.rides.filter((ride) => ride.requestId === naomi)).toMatchObject([
      {
        name: "Naomi Placeholder",
        phone: "+17055550120",
        note: "Please come to the side door.",
      },
      { direction: "from_church" },
    ]);
    const mine = await getMyRequest(await viewerFor("Naomi"), taken.sunday);
    expect(mine?.legs[0]?.driver).toEqual({ firstName: "Samuel", phone: "+17055550105" });

    expect(await releaseRide(samuel, naomi, ["to_church", "from_church"])).toBe(true);
    const after = JSON.stringify(await getDriverSunday(samuel));
    expect(after).not.toMatch(/Naomi|5550120|side door/);
    const board = await getBoard(coordinator, taken.sunday);
    const row = board.find((request) => request.id === naomi);
    expect(row?.legs.every((leg) => leg.driverBackedOut)).toBe(true);
    // Confirming it again takes it off the urgent list.
    await takeRide(samuel, naomi, ["to_church"]);
    expect((await legsOf("Naomi")).to_church?.releasedAt).toBeNull();
  });

  it("never offers a driver their own request", async () => {
    const naomi = await viewerFor("Naomi");
    await db
      .update(people)
      .set({ driverStatus: "approved" })
      .where(eq(people.id, naomi.personId));
    // She rides to church and drives home.
    const id = await requestOf("Naomi");
    await change("Naomi", { direction: "to_church" });
    await saveAnswer(naomi, naomi.personId, await yes({ toChurch: false }));
    expect((await getDriverSunday(naomi)).open.map((ride) => ride.requestId)).not.toContain(id);
    expect(await takeRide(naomi, id, ["to_church"])).toEqual({ status: "not-driving" });
    expect(await takeRide(naomi, id, ["from_church"])).toEqual({ status: "gone" });
    expect(await findDrivers(coordinator, id)).not.toContainEqual(
      expect.objectContaining({ id: naomi.personId }),
    );
  });

  it("forgets riders at midnight, and stops offering rides to church after pickup", async () => {
    const ben = await viewerFor("Ben");
    clock.now = new Date("2026-12-27T16:00:00Z");
    const afternoon = await getDriverSunday(ben);
    expect(afternoon.rides).toHaveLength(3);
    expect(afternoon.open.every((ride) => !ride.directions.includes("to_church"))).toBe(true);
    expect(await takeRide(ben, await requestOf("Caleb"), ["to_church"])).toEqual({
      status: "gone",
    });
    clock.now = new Date("2026-12-28T05:01:00Z");
    expect(JSON.stringify(await getDriverSunday(ben))).not.toMatch(/Ada|Joy|Example Street/);
  });
});

describe("pausing a driver", () => {
  it("takes away rides and addresses at once, but not their own ride", async () => {
    const ben = await personNamed("Ben");
    await signInPerson(ben.id, true);
    await setDriverStatus(coordinator, ben.id, "paused");
    expect(await statusesOf("Ada")).toEqual(["open", "open"]);
    const viewer = await getPerson();
    expect(viewer).not.toBeNull();
    await expect(getDriverSunday(viewer)).rejects.toThrow("Not allowed");
    expect(await getMyRequest(viewer, await getThisSunday())).toBeNull();
    await setDriverStatus(coordinator, ben.id, "approved");
    expect((await getDriverSunday(viewer)).rides).toEqual([]);
  });

  it("only allows changes that make sense", async () => {
    const joy = await personNamed("Joy");
    await setDriverStatus(coordinator, joy.id, "approved");
    expect((await personNamed("Joy")).driverStatus).toBe("none");
    const daniel = await personNamed("Daniel");
    await setDriverStatus(coordinator, daniel.id, "approved");
    expect((await personNamed("Daniel")).driverStatus).toBe("pending");
  });
});

it("compares seats with people for each way", async () => {
  const { balance, cars } = await getCars(coordinator, await getThisSunday());
  // To church: Ben 4, Grace 3 twice, Tunde 6, Samuel 4. Home: Ben 4, Grace 3 twice, Ruth 2, Samuel 4.
  expect(balance.map((way) => way.seats)).toEqual([20, 16]);
  const grace = cars.find((car) => car.name === "Grace Example");
  expect(grace?.trips[0]?.riders.map((rider) => rider.name)).toEqual([
    "Peter Placeholder",
    "Mercy Demo",
  ]);
});

it("corrects a person's details, for where they start or are picked up", async () => {
  const place = await landmarkId("Portage Place");
  for (const name of ["Ben", "Joy"]) {
    const { id } = await personNamed(name);
    await savePerson(coordinator, id, { ...wade, firstName: name, landmarkId: place });
  }
  expect((await personNamed("Ben")).drivesFromLandmarkId).toBe(place);
  expect((await personNamed("Joy")).landmarkId).toBe(place);
});

it("puts what someone did last first on the home page", async () => {
  expect(await getDriverSummary(await viewerFor("Ben"))).toMatchObject({
    answer: "yes",
    ridesTaken: 3,
    hasRidden: false,
    ridesFirst: false,
  });
});
