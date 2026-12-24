import { describe, expect, it } from "vitest";
import { cutoffMoment, torontoMoment } from "@/lib/dates";
import {
  canMove,
  choiceFor,
  directionsFor,
  freeSeats,
  hasRideLeft,
  howNear,
  mostFree,
  nearestFirst,
  openDirections,
  readyTimes,
  ridesThatNoLongerFit,
  seatsLeft,
  settledStatus,
  startingStatus,
  statusWithoutDriver,
  tripWithRoom,
  waysThatClash,
  type Car,
  type CarRide,
  type LegStatus,
  type SundayTimes,
} from "@/lib/rides";
import { legStatus } from "@/lib/schema";

const sunday: SundayTimes = {
  date: "2026-12-27",
  pickupStart: "09:00",
  pickupEnd: "10:00",
  cutoffAt: cutoffMoment("2026-12-27", "20:00"),
  isCancelled: false,
};
const at = (date: string, time: string) => torontoMoment(date, time);

describe("status changes", () => {
  // Written out in full, separately from the code, so a slip in either shows up.
  const allowed = new Set([
    "held>open",
    "held>offered",
    "held>cancelled",
    "open>confirmed",
    "open>offered",
    "open>held",
    "open>cancelled",
    "offered>confirmed",
    "offered>open",
    "offered>held",
    "offered>cancelled",
    "confirmed>picked_up",
    "confirmed>open",
    "confirmed>held",
    "confirmed>cancelled",
    "picked_up>completed",
    // Undoing a mistaken tap.
    "picked_up>confirmed",
    "completed>picked_up",
  ]);
  const all = legStatus.enumValues.flatMap((from) =>
    legStatus.enumValues.map((to) => [from, to] as [LegStatus, LegStatus]),
  );
  it.each(all)("%s to %s", (from, to) => {
    expect(canMove(from, to)).toBe(allowed.has(`${from}>${to}`));
  });
});

describe("where a new ride starts", () => {
  it.each([
    [false, true, false, "open"],
    [true, true, false, "held"],
    [false, false, false, "held"],
    [true, true, true, "open"],
    [true, false, true, "held"],
    [false, false, true, "held"],
  ])("late %s, adult %s, by coordinator %s: %s", (isLate, adultTravelling, by, status) => {
    expect(startingStatus({ isLate, adultTravelling, addedByCoordinator: by })).toBe(status);
  });
});

describe("what can still be asked for", () => {
  it("allows both ways until the pickup window ends", () => {
    expect(openDirections(sunday, at("2026-12-24", "12:00"))).toHaveLength(2);
    // The cutoff is soft: late, but not refused.
    expect(openDirections(sunday, at("2026-12-26", "23:00"))).toHaveLength(2);
    expect(openDirections(sunday, at("2026-12-27", "10:00"))).toHaveLength(2);
  });
  it("allows only a ride home after that, until midnight", () => {
    expect(openDirections(sunday, at("2026-12-27", "10:01"))).toEqual(["from_church"]);
    expect(openDirections(sunday, at("2026-12-27", "23:59"))).toEqual(["from_church"]);
    expect(openDirections(sunday, at("2026-12-28", "00:00"))).toEqual([]);
  });
  it("allows nothing on a cancelled Sunday", () => {
    expect(openDirections({ ...sunday, isCancelled: true }, at("2026-12-24", "12:00"))).toEqual(
      [],
    );
  });
});

describe("ready times", () => {
  it("offers every quarter hour in the window", () => {
    expect(readyTimes(sunday, at("2026-12-24", "12:00"))).toEqual([
      "09:00",
      "09:15",
      "09:30",
      "09:45",
      "10:00",
    ]);
  });
  it("leaves out times that have passed on the day", () => {
    expect(readyTimes(sunday, at("2026-12-27", "09:20"))).toEqual(["09:30", "09:45", "10:00"]);
  });
  it("uses the right moment on the day the clocks change", () => {
    const spring = { ...sunday, date: "2027-03-14" };
    expect(readyTimes(spring, new Date("2027-03-14T13:30:00Z"))).toEqual([
      "09:30",
      "09:45",
      "10:00",
    ]);
  });
});

describe("seats", () => {
  it("counts offers and finished rides, but not open, held or cancelled ones", () => {
    const rides = legStatus.enumValues.map((status) => ({ status, headcount: 1 }));
    expect(seatsLeft(7, rides)).toBe(3);
  });
  it("counts people, not requests", () => {
    expect(seatsLeft(4, [{ status: "confirmed", headcount: 3 }])).toBe(1);
  });
});

describe("cars", () => {
  const car: Car = { seats: 4, toChurch: true, fromChurch: true, maxTrips: 1 };
  const twoTrips = { ...car, maxTrips: 2 };
  const ride = (headcount: number, tripNumber = 1): CarRide => ({
    status: "confirmed",
    direction: "to_church",
    headcount,
    tripNumber,
  });

  it("gives each direction and trip its own seats", () => {
    const rides = [ride(3), { ...ride(1, 2), status: "offered" as const }];
    expect(freeSeats(twoTrips, rides, "to_church")).toEqual([
      { trip: 1, free: 1 },
      { trip: 2, free: 3 },
    ]);
    expect(freeSeats(car, rides, "from_church")).toEqual([{ trip: 1, free: 4 }]);
    expect(freeSeats({ ...car, toChurch: false }, rides, "to_church")).toEqual([]);
  });
  it("keeps a group together, on the first trip with room for all of it", () => {
    expect(tripWithRoom(twoTrips, [ride(2)], "to_church", 2)).toBe(1);
    expect(tripWithRoom(twoTrips, [ride(2)], "to_church", 3)).toBe(2);
    // Two free on each trip is not room for three.
    expect(tripWithRoom(twoTrips, [ride(2), ride(2, 2)], "to_church", 3)).toBeNull();
    expect(tripWithRoom(car, [], "to_church", 5)).toBeNull();
    expect(tripWithRoom({ ...car, toChurch: false }, [], "to_church", 1)).toBeNull();
  });
  it("knows the largest group that still fits", () => {
    expect(mostFree(twoTrips, [ride(3), ride(1, 2)], "to_church")).toBe(3);
    expect(mostFree(car, [ride(4)], "to_church")).toBe(0);
    expect(mostFree({ ...car, toChurch: false }, [], "to_church")).toBe(0);
  });
  it("names the rides that stop fitting, and which have no choice", () => {
    const first = ride(2);
    const second = ride(1);
    const later = ride(1, 2);
    const all = [first, second, later];
    expect(ridesThatNoLongerFit(twoTrips, all)).toEqual([]);
    // Too few seats: the driver picks between everyone on that trip.
    expect(ridesThatNoLongerFit({ ...twoTrips, seats: 2 }, all)).toEqual([
      { ride: first, must: false },
      { ride: second, must: false },
    ]);
    // The second trip is gone, so its ride has to go.
    expect(ridesThatNoLongerFit(car, all)).toEqual([{ ride: later, must: true }]);
    expect(ridesThatNoLongerFit({ ...twoTrips, toChurch: false }, all)).toHaveLength(3);
  });
  it("puts the nearest first", () => {
    const start = { landmarkId: "a", zone: "north" };
    expect(howNear(start, start)).toBe("same");
    expect(howNear(start, { landmarkId: "b", zone: "north" })).toBe("near");
    expect(howNear(start, { landmarkId: "c", zone: "east" })).toBe("elsewhere");
    // Two unknown places are not the same place.
    const unknown = { landmarkId: null, zone: null };
    expect(howNear(unknown, unknown)).toBe("elsewhere");
    expect((["elsewhere", "same", "near"] as const).toSorted(nearestFirst)).toEqual([
      "same",
      "near",
      "elsewhere",
    ]);
  });
});

it("sends a ride without an adult to the coordinator, not to every driver", () => {
  expect(statusWithoutDriver(true)).toBe("open");
  expect(statusWithoutDriver(false)).toBe("held");
});

it("counts past rides as done even if nobody tapped", () => {
  expect(settledStatus("confirmed", true)).toBe("completed");
  expect(settledStatus("picked_up", true)).toBe("completed");
  expect(settledStatus("open", true)).toBe("open");
  expect(settledStatus("confirmed", false)).toBe("confirmed");
});

it("turns a choice into rides and back", () => {
  expect(directionsFor("both")).toEqual(["to_church", "from_church"]);
  expect(directionsFor("from_church")).toEqual(["from_church"]);
  for (const choice of ["both", "to_church", "from_church"] as const) {
    expect(choiceFor(directionsFor(choice))).toBe(choice);
  }
  expect(choiceFor([])).toBeUndefined();
});

it("says whether a ride is still to come", () => {
  expect(hasRideLeft(["completed", "confirmed"])).toBe(true);
  expect(hasRideLeft(["completed", "picked_up"])).toBe(true);
  expect(hasRideLeft(["completed", "open"])).toBe(true);
  expect(hasRideLeft(["completed", "cancelled"])).toBe(false);
  expect(hasRideLeft(["completed", "completed"])).toBe(false);
  expect(hasRideLeft([])).toBe(false);
});

it("lets someone ride one way and drive the other, but not both the same way", () => {
  const toChurch = { toChurch: true, fromChurch: false };
  const bothWays = { toChurch: true, fromChurch: true };
  expect(waysThatClash(toChurch, ["to_church"])).toEqual(["to_church"]);
  expect(waysThatClash(toChurch, ["from_church"])).toEqual([]);
  expect(waysThatClash(bothWays, ["from_church"])).toEqual(["from_church"]);
  expect(waysThatClash(bothWays, ["to_church", "from_church"])).toHaveLength(2);
  expect(waysThatClash(null, ["to_church"])).toEqual([]);
});
