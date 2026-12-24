/** Rides and cars: taking, offering, giving back and the day itself, on a real Postgres. */
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findDrivers, getBoard, getCars, openToDrivers } from "@/lib/board";
import type { Database } from "@/lib/db";
import { answerProblem, getAnswer, getDriverSunday } from "@/lib/drivers";
import { setDriverStatus } from "@/lib/links";
import {
  answerOffer,
  changeTrip,
  offerRide,
  releaseRide,
  saveAnswer,
  saveProgress,
  takeDriverOff,
  takeRide,
} from "@/lib/matching";
import { cancelRides, saveNewRequest } from "@/lib/requests";
import { getMyRequest, sayReady } from "@/lib/rider";
import type { Direction } from "@/lib/rides";
import * as schema from "@/lib/schema";
import { getThisSunday } from "@/lib/sundays";
import type { RideInput } from "@/lib/validation";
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
const { availability, rideLegs, rideRequests } = schema;

beforeAll(async () => {
  ({ db, pool } = await createTestDatabase("matching"));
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

/** 9:10 AM on the Sunday, inside the pickup window. */
const SUNDAY_MORNING = new Date("2026-12-27T14:10:00Z");
const { personNamed, viewerFor, requestOf, legsOf, statusesOf, yes, change } = shortcuts(
  () => db,
);

const aRide: RideInput = {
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

/** Turns an invented rider into an approved driver too. */
async function letDrive(firstName: string) {
  const viewer = await viewerFor(firstName);
  await db
    .update(schema.people)
    .set({ driverStatus: "approved" })
    .where(eq(schema.people.id, viewer.personId));
  return viewer;
}

describe("riding and driving on one Sunday", () => {
  it("asks before cancelling a ride, and cancels only what was ticked", async () => {
    const naomi = await letDrive("Naomi");
    const drive = async (cancel: Direction[], ways = {}) =>
      saveAnswer(naomi, naomi.personId, await yes(ways), [], cancel);

    expect(await drive([])).toEqual({
      status: "riding",
      directions: expect.arrayContaining(["to_church", "from_church"]),
      hasStarted: false,
    });
    // One tick is not enough for two rides.
    expect((await drive(["to_church"])).status).toBe("riding");
    expect(await statusesOf("Naomi")).toEqual(["open", "open"]);
    expect((await getAnswer(naomi, naomi.personId))?.said).not.toBe("yes");

    // She drives to church and still gets a ride home. The extra tick does nothing.
    expect(await drive(["to_church", "from_church"], { fromChurch: false })).toEqual({
      status: "saved",
    });
    const legs = await legsOf("Naomi");
    expect(legs.to_church?.status).toBe("cancelled");
    expect(legs.from_church?.status).toBe("open");

    expect(await drive(["from_church"])).toEqual({ status: "saved" });
    expect((await getMyRequest(naomi, await getThisSunday()))?.isCancelled).toBe(true);
  });

  it("frees the seats in the car they were going to ride in", async () => {
    const ada = await letDrive("Ada");
    const ben = await viewerFor("Ben");
    const inBensCar = async () =>
      (await db.select().from(rideLegs).where(eq(rideLegs.driverId, ben.personId))).filter(
        (leg) => leg.status === "confirmed",
      ).length;
    const before = await inBensCar();
    const both: Direction[] = ["to_church", "from_church"];
    expect(await saveAnswer(ada, ada.personId, await yes(), [], both)).toEqual({
      status: "saved",
    });
    expect(await inBensCar()).toBe(before - 2);
  });

  it("cannot cancel a ride that has started", async () => {
    clock.now = SUNDAY_MORNING;
    const ada = await letDrive("Ada");
    const toChurch = (await legsOf("Ada")).to_church!;
    await saveProgress(await viewerFor("Ben"), toChurch.id, "picked-up");
    expect(
      await saveAnswer(ada, ada.personId, await yes({ fromChurch: false }), [], ["to_church"]),
    ).toEqual({ status: "riding", directions: ["to_church"], hasStarted: true });
  });

  it("does not let a driver ask for a ride the way they are driving", async () => {
    const tunde = await viewerFor("Tunde");
    const sunday = await getThisSunday();
    // Tunde drives to church only.
    const asked = await saveNewRequest(tunde, tunde.personId, sunday, aRide);
    expect(asked).toEqual({
      status: "driving",
      directions: ["to_church"],
      personId: tunde.personId,
    });
    expect(await getMyRequest(tunde, sunday)).toBeNull();
    // The coordinator meets the same rule.
    expect((await saveNewRequest(coordinator, tunde.personId, sunday, aRide)).status).toBe(
      "driving",
    );

    const home = { ...aRide, direction: "from_church" as const, readyFrom: "" };
    expect((await saveNewRequest(tunde, tunde.personId, sunday, home)).status).toBe("saved");
    expect((await change("Tunde", { direction: "both", readyFrom: "09:15" })).status).toBe(
      "driving",
    );
    expect(await statusesOf("Tunde")).toEqual(["open"]);
  });

  it("lets a paused driver ask for a ride, and gives them no riders if they return", async () => {
    const tunde = await viewerFor("Tunde");
    await setDriverStatus(coordinator, tunde.personId, "paused");
    const sunday = await getThisSunday();
    expect((await saveNewRequest(tunde, tunde.personId, sunday, aRide)).status).toBe("saved");
    await setDriverStatus(coordinator, tunde.personId, "approved");
    expect(await takeRide(tunde, await requestOf("Caleb"), ["to_church"])).toEqual({
      status: "not-driving",
    });
  });
});

describe("two people at the same moment", () => {
  // Repeated, because a race can pass once by luck.
  const TIMES = 8;

  it("gives a ride to exactly one of two drivers", async () => {
    const [samuel, tunde] = [await viewerFor("Samuel"), await viewerFor("Tunde")];
    const caleb = await requestOf("Caleb");
    for (let time = 0; time < TIMES; time++) {
      const results = await Promise.all([
        takeRide(samuel, caleb, ["to_church"]),
        takeRide(tunde, caleb, ["to_church"]),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(["gone", "taken"]);
      const winner = results[0].status === "taken" ? samuel : tunde;
      expect((await legsOf("Caleb")).to_church?.driverId).toBe(winner.personId);
      await releaseRide(winner, caleb, ["to_church"]);
    }
  });

  it("never fills a car twice when one driver takes two rides at once", async () => {
    const samuel = await viewerFor("Samuel");
    // Three seats are left: Naomi's two and Caleb's one fit, but not with another two.
    await db
      .update(rideRequests)
      .set({ headcount: 2 })
      .where(eq(rideRequests.id, await requestOf("Caleb")));
    const ids = [await requestOf("Naomi"), await requestOf("Caleb")];
    for (let time = 0; time < TIMES; time++) {
      const results = await Promise.all(ids.map((id) => takeRide(samuel, id, ["to_church"])));
      expect(results.map((result) => result.status).sort()).toEqual(["no-room", "taken"]);
      for (const id of ids) await releaseRide(samuel, id, ["to_church"]);
    }
  });

  it("lets a cancellation win cleanly, whichever comes first", async () => {
    const samuel = await viewerFor("Samuel");
    for (const name of ["Caleb", "Naomi", "Rose", "Lola"]) {
      const rider = await viewerFor(name);
      const id = await requestOf(name);
      const [, cancelled] = await Promise.all([
        takeRide(samuel, id, ["to_church"]),
        cancelRides(rider, id, "all"),
      ]);
      expect(cancelled).toBe(true);
      expect(await statusesOf(name)).toEqual(["cancelled", "cancelled"]);
    }
  });

  it("leaves a paused driver with nothing, even while they are taking a ride", async () => {
    const samuel = await viewerFor("Samuel");
    const caleb = await requestOf("Caleb");
    for (let time = 0; time < TIMES; time++) {
      const [, paused] = await Promise.allSettled([
        takeRide(samuel, caleb, ["to_church"]),
        setDriverStatus(coordinator, samuel.personId, "paused"),
      ]);
      // The ride may be refused, but the pause must always go through.
      expect(paused.status).toBe("fulfilled");
      const left = await db
        .select()
        .from(rideLegs)
        .where(eq(rideLegs.driverId, samuel.personId));
      expect(left).toEqual([]);
      await setDriverStatus(coordinator, samuel.personId, "approved");
    }
  });

  it("pauses a driver even while they are saving their answer", async () => {
    const ben = await viewerFor("Ben");
    for (let time = 0; time < TIMES; time++) {
      const [, paused] = await Promise.allSettled([
        saveAnswer(ben, ben.personId, await yes()),
        setDriverStatus(coordinator, ben.personId, "paused"),
      ]);
      expect(paused.status).toBe("fulfilled");
      await setDriverStatus(coordinator, ben.personId, "approved");
    }
  });

  it("lets someone ride or drive, never both, when they ask for both at once", async () => {
    const esther = await viewerFor("Esther");
    const sunday = await getThisSunday();
    for (let time = 0; time < TIMES; time++) {
      const [asked, answered] = await Promise.all([
        saveNewRequest(esther, esther.personId, sunday, aRide),
        saveAnswer(esther, esther.personId, await yes()),
      ]);
      expect([asked.status, answered.status]).toSatisfy(
        ([ride, drive]: string[]) =>
          (ride === "saved" && drive === "riding") || (ride === "driving" && drive === "saved"),
      );
      if (asked.status === "saved") await cancelRides(esther, await requestOf("Esther"), "all");
      else await saveAnswer(esther, esther.personId, null);
    }
  });

  it("keeps the seats right when a rider adds people as the driver takes another", async () => {
    const samuel = await viewerFor("Samuel");
    const naomi = await requestOf("Naomi");
    // Isaac has one of four seats. Naomi needs two, so Isaac can grow to two but not three.
    const [taken, changed] = await Promise.all([
      takeRide(samuel, naomi, ["to_church"]),
      change("Isaac", { headcount: 3 }),
    ]);
    const wins = [taken.status === "taken", changed.status === "saved"];
    expect(wins.filter(Boolean)).toHaveLength(1);
  });
});

describe("taking both ways", () => {
  it("takes both or neither", async () => {
    const tunde = await viewerFor("Tunde");
    const naomi = await requestOf("Naomi");
    // Tunde only drives to church.
    expect(await takeRide(tunde, naomi, ["to_church", "from_church"])).toEqual({
      status: "not-driving",
    });
    const ruth = await viewerFor("Ruth");
    await saveAnswer(ruth, ruth.personId, await yes({ seats: 2 }));
    // Two free to church but only one for the ride home.
    expect(await takeRide(ruth, naomi, ["to_church", "from_church"])).toEqual({
      status: "no-room",
      needs: 2,
      has: 1,
    });
    expect(await statusesOf("Naomi")).toEqual(["open", "open"]);
  });

  it("uses the second trip when the first is full, and can move between them", async () => {
    const grace = await viewerFor("Grace");
    // Grace's first trip to church holds Peter's two and an offer for Mercy.
    expect(await takeRide(grace, await requestOf("Caleb"), ["to_church"])).toEqual({
      status: "taken",
    });
    const leg = (await legsOf("Caleb")).to_church!;
    expect(leg.tripNumber).toBe(2);
    expect(await changeTrip(grace, leg.id)).toBe(false);
    await answerOffer(grace, await requestOf("Mercy"), false);
    expect(await changeTrip(grace, leg.id)).toBe(true);
    expect((await legsOf("Caleb")).to_church!.tripNumber).toBe(1);
  });
});

describe("someone travelling without an adult", () => {
  it("is never on the open list, and only the coordinator picks the driver", async () => {
    const joel = await requestOf("Joel");
    await openToDrivers(coordinator, joel);
    expect(await statusesOf("Joel")).toEqual(["held", "held"]);

    const samuel = await viewerFor("Samuel");
    expect(await takeRide(samuel, joel, ["to_church"])).toEqual({ status: "gone" });
    expect(await offerRide(coordinator, joel, samuel.personId, ["to_church"], false)).toEqual({
      status: "taken",
    });
    const [offer] = (await getDriverSunday(samuel)).offers;
    expect(offer).toMatchObject({ requestId: joel, adultTravelling: false });
    expect(JSON.stringify(offer)).not.toMatch(/Joel|5550123/);

    expect(await answerOffer(samuel, joel, false)).toBe(true);
    expect(await statusesOf("Joel")).toEqual(["held", "held"]);
    await offerRide(coordinator, joel, samuel.personId, ["to_church"], true);
    expect((await legsOf("Joel")).to_church?.status).toBe("confirmed");
    await releaseRide(samuel, joel, ["to_church"]);
    expect(await statusesOf("Joel")).toEqual(["held", "held"]);
    const board = await getBoard(coordinator, await getThisSunday());
    expect(board.find((row) => row.id === joel)?.legs[0]?.driverBackedOut).toBe(true);
  });

  it("goes back to the coordinator with a note to tell the driver", async () => {
    expect(await change("Ada", { adultTravelling: false })).toEqual({ status: "saved" });
    const board = await getBoard(coordinator, await getThisSunday());
    expect(board.find((row) => row.name === "Ada Example")?.legs).toMatchObject([
      { status: "held", hadDriver: "Ben", driverBackedOut: false },
      { status: "held", hadDriver: "Ben" },
    ]);
    const ben = await getDriverSunday(await viewerFor("Ben"));
    expect(ben.lost).toHaveLength(2);
    expect(JSON.stringify(ben)).not.toMatch(/Ada|0111/);
  });
});

describe("offers", () => {
  it("hold a seat, tell the rider nothing, and are answered once", async () => {
    const grace = await viewerFor("Grace");
    const mercy = await requestOf("Mercy");
    const before = await getMyRequest(await viewerFor("Mercy"), await getThisSunday());
    expect(before?.legs[0]).toMatchObject({ status: "offered", driver: undefined });
    expect(await answerOffer(grace, mercy, true)).toBe(true);
    expect((await legsOf("Mercy")).to_church?.status).toBe("confirmed");
    expect(await answerOffer(grace, mercy, false)).toBe(false);
  });

  it("show the coordinator who said no, until someone else is asked", async () => {
    const mercy = await requestOf("Mercy");
    const row = async () =>
      (await getBoard(coordinator, await getThisSunday())).find((each) => each.id === mercy)!
        .legs[0]!;
    await answerOffer(await viewerFor("Grace"), mercy, false);
    expect(await row()).toMatchObject({ status: "open", declinedBy: "Grace" });
    const tunde = (await viewerFor("Tunde")).personId;
    await offerRide(coordinator, mercy, tunde, ["to_church"], false);
    expect(await row()).toMatchObject({ status: "offered", declinedBy: null });
    // Withdrawing leaves no trace of the driver.
    await takeDriverOff(coordinator, mercy, "to_church");
    expect(await row()).toMatchObject({ status: "open", declinedBy: null, hadDriver: null });
  });

  it("list drivers with room, nearest first, and refuse the others", async () => {
    const naomi = await requestOf("Naomi");
    const found = await findDrivers(coordinator, naomi);
    // Ruth has one seat left. Esther has not answered.
    expect(found.map((driver) => driver.name)).not.toContain("Ruth Demo");
    expect(found.map((driver) => driver.name)).not.toContain("Esther Mockup");
    expect(found.at(-1)?.name).toBe("Tunde Placeholder");
    const esther = (await personNamed("Esther")).id;
    const daniel = (await personNamed("Daniel")).id;
    const offer = (id: string) => offerRide(coordinator, naomi, id, ["to_church"], true);
    expect(await offer(esther)).toEqual({ status: "not-driving" });
    expect(await offer(daniel)).toEqual({ status: "not-driving" });
  });

  it("let the coordinator take a driver off a ride", async () => {
    const ada = await requestOf("Ada");
    expect(await takeDriverOff(coordinator, ada, "to_church")).toBe(true);
    expect((await legsOf("Ada")).to_church).toMatchObject({ status: "open", driverId: null });
    expect((await legsOf("Ada")).from_church?.status).toBe("confirmed");
    expect(await takeDriverOff(coordinator, ada, "to_church")).toBe(false);
  });
});

describe("changing what a driver offers", () => {
  it("asks which rides to give back, and never picks one silently", async () => {
    const ben = await viewerFor("Ben");
    // Ada's two and Joy's one are going to church with Ben.
    const fewer = await yes({ seats: 2 });
    const result = await saveAnswer(ben, ben.personId, fewer);
    expect(result).toMatchObject({ status: "choose" });
    const [car] = await db
      .select()
      .from(availability)
      .where(eq(availability.personId, ben.personId));
    expect(car?.seats).toBe(4);
    const state = await answerProblem(ben, ben.personId, result);
    expect(state?.release?.map((ride) => ride.label).sort()).toEqual([
      "Ada, 2 people, to church",
      "Joy, 1 person, to church",
    ]);
    const joy = (await legsOf("Joy")).to_church!.id;
    expect(await saveAnswer(ben, ben.personId, fewer, [joy])).toEqual({ status: "saved" });
    expect((await legsOf("Joy")).to_church).toMatchObject({ status: "open", driverId: null });
    expect(await statusesOf("Ada")).toEqual(["confirmed", "confirmed"]);
  });

  it("gives everything back for 'I can't make it'", async () => {
    const grace = await viewerFor("Grace");
    expect(await saveAnswer(grace, grace.personId, null)).toEqual({ status: "saved" });
    expect(await statusesOf("Peter")).toEqual(["open", "open"]);
    expect((await legsOf("Peter")).to_church?.releasedAt).not.toBeNull();
    expect((await legsOf("Mercy")).to_church?.offerDeclinedAt).not.toBeNull();
    // Next time, the form still starts with what Grace usually offers.
    expect(await getAnswer(grace, grace.personId)).toMatchObject({
      said: "no",
      answers: { seats: 3, twoTrips: true },
    });
  });

  it("does not name the rider of an offer that no longer fits", async () => {
    const grace = await viewerFor("Grace");
    const input = await yes({ seats: 2, twoTrips: true });
    const state = await answerProblem(
      grace,
      grace.personId,
      await saveAnswer(grace, grace.personId, input),
    );
    expect(JSON.stringify(state)).toContain("Offered ride near Lansdowne Place Mall");
    expect(JSON.stringify(state)).not.toContain("Mercy");
  });

  it("lets the coordinator answer for a driver who phoned", async () => {
    const { id } = await personNamed("Esther");
    expect(await saveAnswer(coordinator, id, await yes({ seats: 3 }))).toEqual({
      status: "saved",
    });
    const { cars, notAnswered } = await getCars(coordinator, await getThisSunday());
    expect(cars.map((car) => car.name)).toContain("Esther Mockup");
    expect(notAnswered).toEqual([]);
  });
});

describe("on the Sunday", () => {
  it("moves a ride along, lets mistakes be undone, and tells the rider", async () => {
    const ben = await viewerFor("Ben");
    const ada = await viewerFor("Ada");
    const { id } = (await legsOf("Ada")).to_church!;
    const status = async () => (await legsOf("Ada")).to_church!.status;
    // Nothing before the day itself.
    await saveProgress(ben, id, "picked-up");
    await sayReady(ada, "to_church");
    expect((await legsOf("Ada")).to_church).toMatchObject({
      status: "confirmed",
      riderReadyAt: null,
    });

    clock.now = SUNDAY_MORNING;
    await sayReady(ada, "to_church");
    const mine = (await getDriverSunday(ben)).rides.find((ride) => ride.legId === id);
    expect(mine).toMatchObject({ isReady: true, isOnMyWay: false });
    await saveProgress(ben, id, "on-my-way");
    const seen = await getMyRequest(ada, await getThisSunday());
    expect(seen?.legs[0]).toMatchObject({ isDriverComing: true, isReady: true });

    await saveProgress(ben, id, "dropped-off");
    expect(await status()).toBe("confirmed");
    await saveProgress(ben, id, "picked-up");
    await saveProgress(ben, id, "undo");
    expect(await status()).toBe("confirmed");
    await saveProgress(ben, id, "picked-up");
    await saveProgress(ben, id, "dropped-off");
    expect(await status()).toBe("completed");
    await saveProgress(ben, id, "undo");
    expect(await status()).toBe("picked_up");
    // Someone in the car cannot be given back by mistake.
    expect(await releaseRide(ben, await requestOf("Ada"), ["to_church"])).toBe(false);
    expect(await saveAnswer(ben, ben.personId, await yes({ seats: 1 }))).toMatchObject({
      status: "choose",
    });
  });

  it("counts past rides as done on the board", async () => {
    const sunday = await getThisSunday();
    clock.now = new Date("2026-12-29T17:00:00Z");
    const ada = (await getBoard(coordinator, sunday)).find((row) => row.name === "Ada Example");
    expect(ada?.legs.map((leg) => leg.status)).toEqual(["completed", "completed"]);
  });
});

it("shows drivers updates and cancellations without a name", async () => {
  await change("Ada", { note: "New gate code" });
  const ben = await viewerFor("Ben");
  const updated = (await getDriverSunday(ben)).rides.filter((ride) => ride.updatedAt);
  expect(updated).toHaveLength(2);
  await cancelRides(await viewerFor("Ada"), await requestOf("Ada"), "all");
  const after = await getDriverSunday(ben);
  expect(after.lost).toMatchObject([
    { isCancelled: true, landmarkName: "Trent University" },
    { isCancelled: true },
  ]);
  expect(JSON.stringify(after)).not.toMatch(/Ada|New gate/);
});
