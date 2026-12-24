/** Who hears what, when and in which words (SPEC.md 9.3 and 18.8). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  isQuiet,
  NOTICE_TEXT,
  planNews,
  planReminders,
  secondsUseful,
  type NewsDriver,
  type NewsRide,
  type Notice,
  type NoticeKind,
  type Regular,
  type SundayNews,
} from "@/lib/notices";
import { CANVAS_COLOUR } from "@/lib/site";
import { codeSchema, deviceSchema, isPushService } from "@/lib/validation";

/** Toronto is five hours behind in December. */
const at = (day: "thu" | "fri" | "sat" | "sun", time: string) => {
  const date = { thu: "24", fri: "25", sat: "26", sun: "27" }[day];
  return new Date(`2026-12-${date}T${time}:00-05:00`);
};
const EARLIER = at("thu", "09:00");

const ride = (change: Partial<NewsRide> = {}): NewsRide => ({
  id: "ride",
  requestId: change.id ?? "ride",
  riderId: "ada",
  direction: "to_church",
  status: "open",
  tripNumber: null,
  driverId: null,
  lastDriverId: null,
  headcount: 1,
  zone: "north",
  landmarkName: "Trent University",
  adultTravelling: true,
  addedByCoordinator: false,
  byCoordinator: false,
  requestedAt: EARLIER,
  requestCancelledAt: null,
  confirmedAt: null,
  offeredAt: null,
  offerDeclinedAt: null,
  releasedAt: null,
  detailsChangedAt: null,
  riderReadyAt: null,
  onMyWayAt: null,
  ...change,
});
const inCar = (change: Partial<NewsRide> = {}) =>
  ride({
    status: "confirmed",
    tripNumber: 1,
    driverId: "ben",
    lastDriverId: "ben",
    confirmedAt: EARLIER,
    ...change,
  });
const released = (change: Partial<NewsRide> = {}) =>
  ride({ lastDriverId: "ben", releasedAt: EARLIER, ...change });

const driver = (id: string, change: Partial<NewsDriver> & { seats?: number } = {}) => {
  const { seats = 4, ...rest } = change;
  return {
    id,
    car: { seats, toChurch: true, fromChurch: true, maxTrips: 1 },
    zone: "north",
    answeredAt: EARLIER,
    wantsOpenRides: true,
    lastOpenNotice: null,
    ...rest,
  } satisfies NewsDriver;
};

type Situation = Partial<Omit<SundayNews, "sunday" | "told">> & {
  sunday?: Partial<SundayNews["sunday"]>;
  told?: string[];
};
const situation = ({ sunday, told = [], ...rest }: Situation = {}): SundayNews => ({
  now: at("thu", "12:00"),
  rides: [],
  drivers: [],
  waiting: [],
  approved: [],
  ...rest,
  sunday: {
    id: "sunday",
    date: "2026-12-27",
    pickupStart: "09:00",
    pickupEnd: "10:00",
    cutoffAt: at("sat", "20:00"),
    isCancelled: false,
    cancelledAt: null,
    timesChangedAt: null,
    ...sunday,
  },
  told: new Set(told),
});
const short = ({ to, kind }: Notice) => `${to}: ${kind}`;
const news = (change: Situation) => planNews(situation(change)).send.map(short).sort();

describe("words", () => {
  const samples = Object.entries(NOTICE_TEXT).map(([kind, text]): [string, string] => {
    if (typeof text === "string") return [kind, text];
    if (kind === "rider-ready") return [kind, NOTICE_TEXT["rider-ready"]("Trent University")];
    if (kind === "still-open") return [kind, NOTICE_TEXT["still-open"](3)];
    return [kind, NOTICE_TEXT["open-rides"](2, "Trent University")];
  });

  it.each(samples)("%s has no number, link or emoji, and fits a locked screen", (_, text) => {
    expect(text).not.toMatch(/\d{3}|https?:|www|@|#|\p{Extended_Pictographic}/u);
    expect(text.length).toBeLessThan(80);
  });

  it("matches the examples in the spec", () => {
    expect(NOTICE_TEXT["open-rides"](2, "Trent University")).toBe(
      "2 people near Trent University need a ride on Sunday.",
    );
    expect(NOTICE_TEXT["open-rides"](1, null)).toBe("1 person needs a ride on Sunday.");
    expect(NOTICE_TEXT["still-open"](3)).toBe(
      "3 people still need a ride tomorrow. Can you help?",
    );
    expect(NOTICE_TEXT["still-open"](1)).toBe(
      "1 person still needs a ride tomorrow. Can you help?",
    );
    expect(NOTICE_TEXT["rider-ready"](null)).toBe("Your rider is ready.");
  });
});

describe("someone's own ride", () => {
  it("tells a rider they have a driver, once for both ways", () => {
    const both = [inCar({ id: "a", requestId: "r" }), inCar({ id: "b", requestId: "r" })];
    const { send } = planNews(situation({ rides: both }));
    expect(send.map(short)).toEqual(["ada: ride-confirmed"]);
    expect(send[0]?.keys).toHaveLength(2);
    expect(news({ rides: both, told: send[0]?.keys })).toEqual([]);
  });

  it("says who changed what to a driver, and only for rides they have", () => {
    const changed = at("thu", "11:00");
    const told = [`confirmed:ride:${EARLIER.toISOString()}`];
    expect(news({ rides: [inCar({ detailsChangedAt: changed })], told })).toEqual([
      "ben: ride-changed",
    ]);
    expect(news({ rides: [inCar({ status: "cancelled" })] })).toEqual(["ben: ride-changed"]);
    // An offer they never accepted, and a ride nobody had taken.
    expect(news({ rides: [inCar({ status: "cancelled", confirmedAt: null })] })).toEqual([]);
    expect(news({ rides: [ride({ status: "cancelled", detailsChangedAt: changed })] })).toEqual(
      [],
    );
  });

  it("tells the driver when no adult is travelling any more", () => {
    const lost = ride({
      status: "held",
      adultTravelling: false,
      lastDriverId: "ben",
      detailsChangedAt: at("thu", "11:00"),
    });
    expect(news({ rides: [lost] })).toEqual([
      "ben: ride-changed",
      "coordinator: needs-attention",
    ]);
  });

  it("tells a driver about rides the coordinator put in or took out, but not their own", () => {
    const confirmed = [`confirmed:ride:${EARLIER.toISOString()}`];
    expect(news({ rides: [inCar({ byCoordinator: true })], told: confirmed })).toEqual([
      "ben: ride-added",
    ]);
    expect(news({ rides: [inCar()], told: confirmed })).toEqual([]);
    // The coordinator did it, so they are not told themselves.
    expect(news({ rides: [released({ byCoordinator: true })] })).toEqual([
      "ada: driver-lost",
      "ben: ride-removed",
    ]);
    expect(news({ rides: [released()] })).toEqual([
      "ada: driver-lost",
      "coordinator: needs-new-driver",
    ]);
  });

  it("asks a driver, and tells the coordinator the answer", () => {
    const offeredAt = at("thu", "11:00");
    const offer = inCar({
      status: "offered",
      confirmedAt: null,
      offeredAt,
      byCoordinator: true,
    });
    expect(news({ rides: [offer] })).toEqual(["ben: ride-offered"]);
    expect(
      news({ rides: [{ ...offer, status: "confirmed", confirmedAt: offeredAt }] }),
    ).toEqual(["ada: ride-confirmed", "coordinator: offer-answered"]);
    const declined = ride({ status: "held", lastDriverId: "ben", offerDeclinedAt: offeredAt });
    expect(news({ rides: [declined] })).toEqual(["coordinator: offer-answered"]);
  });

  it("covers the day itself", () => {
    const now = at("sun", "09:10");
    const told = [`confirmed:ride:${EARLIER.toISOString()}`];
    const { send } = planNews(situation({ now, told, rides: [inCar({ riderReadyAt: now })] }));
    expect(send.map(({ to, text }) => [to, text])).toEqual([
      ["ben", "Your rider near Trent University is ready."],
    ]);
    expect(news({ now, told, rides: [inCar({ onMyWayAt: now })] })).toEqual([
      "ada: driver-coming",
    ]);
  });
});

describe("the coordinator", () => {
  const late = ride({ status: "held" });

  it("hears about late requests, but not ones they added themselves", () => {
    expect(news({ rides: [late] })).toEqual(["coordinator: needs-attention"]);
    expect(news({ rides: [{ ...late, addedByCoordinator: true }] })).toEqual([]);
  });

  it("hears about Sunday's rides at any hour, and new drivers from 7 AM", () => {
    const waiting = [{ id: "daniel", since: EARLIER }];
    expect(news({ now: at("fri", "23:30"), rides: [late], waiting })).toEqual([
      "coordinator: needs-attention",
    ]);
    expect(news({ now: at("fri", "07:00"), waiting })).toEqual(["coordinator: driver-waiting"]);
  });
});

describe("quiet hours", () => {
  it.each([
    ["20:59", false],
    ["21:00", true],
    ["06:59", true],
    ["07:00", false],
  ])("at %s on a Friday is %s", (time, quiet) => {
    expect(isQuiet(at("fri", time))).toBe(quiet);
    // The same for someone's own ride. Held, not lost.
    expect(news({ now: at("fri", time), rides: [inCar()] })).toHaveLength(quiet ? 0 : 1);
    expect(planNews(situation({ now: at("fri", time), rides: [inCar()] })).settled).toEqual([]);
  });

  it("end at 6 AM on the Sunday for someone's own ride and for a lost driver", () => {
    const lost = { rides: [released()], drivers: [driver("samuel")] };
    expect(news({ now: at("sun", "05:59"), ...lost })).toEqual([
      "coordinator: needs-new-driver",
    ]);
    expect(news({ now: at("sun", "06:00"), ...lost })).toEqual([
      "ada: driver-lost",
      "coordinator: needs-new-driver",
      "samuel: needs-new-driver",
    ]);
  });

  it("sends in the morning only what is still true", () => {
    // Lost a driver at 10 PM and found another at 11 PM.
    const found = inCar({
      driverId: "samuel",
      lastDriverId: "samuel",
      confirmedAt: at("thu", "23:00"),
    });
    expect(news({ now: at("fri", "07:05"), rides: [found] })).toEqual(["ada: ride-confirmed"]);
  });
});

describe("new open rides", () => {
  it("go to drivers in the same part of town with room", () => {
    const drivers = [
      driver("near"),
      driver("far", { zone: "south" }),
      driver("full", { seats: 1 }),
      driver("no-thanks", { wantsOpenRides: false }),
      driver("not-driving", { car: null }),
    ];
    const plan = planNews(situation({ rides: [ride({ headcount: 2 })], drivers }));
    expect(plan.send.map(({ to, text }) => [to, text])).toEqual([
      ["near", "2 people near Trent University need a ride on Sunday."],
    ]);
    expect(plan.settled).toEqual(["open:ride"]);
  });

  it("go to every driver with room when nobody nearby has any", () => {
    const drivers = [driver("far", { zone: "south" }), driver("east", { zone: "east" })];
    expect(news({ rides: [ride()], drivers })).toEqual(["east: open-rides", "far: open-rides"]);
  });

  it("count people once, even both ways, and name a place only if they share it", () => {
    const rides = [
      ride({ id: "a", requestId: "r1", headcount: 2 }),
      ride({ id: "b", requestId: "r1", headcount: 2, direction: "from_church" }),
      ride({ id: "c", requestId: "r2", landmarkName: "Severn Court" }),
    ];
    const [notice] = planNews(situation({ rides, drivers: [driver("ben")] })).send;
    expect(notice?.text).toBe("3 people need a ride on Sunday.");
  });

  it("reach each driver once in 3 hours, counting everything open now", () => {
    const rides = [ride({ id: "old" }), ride({ id: "new", riderId: "joy" })];
    const told = ["open:old"];
    const recently = driver("ben", { lastOpenNotice: at("thu", "09:01") });
    expect(news({ rides, told, drivers: [recently] })).toEqual([]);
    const earlier = driver("ben", { lastOpenNotice: at("thu", "09:00") });
    const [notice] = planNews(situation({ rides, told, drivers: [earlier] })).send;
    expect(notice?.text).toBe("2 people near Trent University need a ride on Sunday.");
  });

  it("are not sent later when they came at night", () => {
    const evening = { rides: [ride()], drivers: [driver("ben")] };
    const { send, settled } = planNews(situation({ now: at("thu", "21:30"), ...evening }));
    expect(send).toEqual([]);
    expect(news({ now: at("fri", "07:05"), told: settled, ...evening })).toEqual([]);
  });

  it("never mention a ride with no adult, one still held, or their own", () => {
    const drivers = [driver("ben")];
    expect(news({ rides: [ride({ adultTravelling: false })], drivers })).toEqual([]);
    expect(news({ rides: [ride({ status: "held" })], drivers })).toEqual([
      "coordinator: needs-attention",
    ]);
    expect(news({ rides: [ride({ riderId: "ben" })], drivers })).toEqual([]);
  });

  it("stop for rides to church once pickup is over", () => {
    const now = at("sun", "10:30");
    expect(news({ now, rides: [ride()], drivers: [driver("ben")] })).toEqual([]);
  });
});

describe("a driver backing out", () => {
  const drivers = [driver("ben"), driver("samuel", { lastOpenNotice: at("thu", "11:59") })];

  it("ignores the 3 hours, and does not ask the same driver again", () => {
    expect(news({ rides: [released()], drivers })).toEqual([
      "ada: driver-lost",
      "coordinator: needs-new-driver",
      "samuel: needs-new-driver",
    ]);
  });

  it("is announced once, even if another driver is free later", () => {
    const { settled } = planNews(situation({ rides: [released()], drivers }));
    const told = [
      ...settled,
      `lost:ride:${EARLIER.toISOString()}`,
      `released:ride:${EARLIER.toISOString()}`,
    ];
    expect(news({ rides: [released()], drivers: [driver("grace")], told })).toEqual([]);
  });

  it("goes only to the coordinator when no adult is travelling", () => {
    const rides = [released({ status: "held", adultTravelling: false })];
    expect(news({ rides, drivers })).toEqual([
      "ada: driver-lost",
      "coordinator: needs-new-driver",
    ]);
  });
});

describe("a changed Sunday", () => {
  const changedAt = at("thu", "11:00");

  it("tells riders and drivers once when it is cancelled, and nothing else", () => {
    const sunday = { isCancelled: true, cancelledAt: changedAt };
    const rides = [
      inCar({ status: "cancelled", requestCancelledAt: changedAt }),
      // Cancelled by the rider before that.
      ride({ id: "b", riderId: "joy", status: "cancelled", requestCancelledAt: EARLIER }),
    ];
    const drivers = [driver("ben"), driver("esther", { car: null })];
    const plan = planNews(situation({ sunday, rides, drivers }));
    expect(plan.send.map(short)).toEqual(["ada: sunday-cancelled", "ben: sunday-cancelled"]);
    // So that "a ride has changed" does not follow it.
    expect(plan.settled).toEqual(["changed:ride:cancelled"]);
  });

  it("tells people about new times only if they answered before", () => {
    const sunday = { timesChangedAt: changedAt };
    const later = at("thu", "11:30");
    const rides = [
      ride({ status: "held", addedByCoordinator: true }),
      ride({
        id: "b",
        riderId: "joy",
        requestedAt: later,
        status: "held",
        addedByCoordinator: true,
      }),
    ];
    const drivers = [driver("ben"), driver("grace", { answeredAt: later })];
    expect(news({ sunday, rides, drivers })).toEqual([
      "ada: times-changed",
      "ben: times-changed",
    ]);
  });
});

it("tells a new driver they are approved, on a phone that has not opened the link yet", () => {
  const approved = [{ id: "daniel", since: EARLIER }];
  const { send } = planNews(situation({ approved }));
  expect(send).toMatchObject([{ to: "daniel", kind: "driver-approved", as: "person" }]);
  expect(news({ approved, now: at("thu", "22:00") })).toEqual([]);
});

describe("reminders", () => {
  const person = (id: string, change: Partial<Regular> = {}): Regular => ({
    id,
    isDriver: false,
    isRider: true,
    lastActiveAt: at("thu", "09:00"),
    wantsReminder: true,
    wantsOpenRides: true,
    hasAnsweredRiding: false,
    isRiding: false,
    isDriving: null,
    ...change,
  });
  const remind = (change: Situation, ...people: Regular[]) =>
    planReminders(situation(change), people).map(short);
  const thursday = { now: at("thu", "18:05") };
  const saturday = { now: at("sat", "18:05"), rides: [ride({ riderId: "joy" })] };

  it("ask regular riders on Thursday, unless they have answered or gone quiet", () => {
    expect(
      remind(
        thursday,
        person("regular"),
        person("asked", { hasAnsweredRiding: true }),
        person("away", { lastActiveAt: new Date("2026-10-28T12:00:00Z") }),
        person("eight-weeks", { lastActiveAt: new Date("2026-10-29T18:00:00Z") }),
        person("switched-off", { wantsReminder: false }),
        person("never-rode", { isRider: false }),
      ),
    ).toEqual(["regular: ask-rider", "eight-weeks: ask-rider"]);
  });

  it("ask drivers once on Thursday, even if they also ride", () => {
    expect(
      remind(
        thursday,
        person("both", { isDriver: true }),
        person("yes", { isDriver: true, isDriving: true }),
        person("no", { isDriver: true, isDriving: false }),
        person("riding", { isDriver: true, isRiding: true, hasAnsweredRiding: true }),
      ),
    ).toEqual(["both: ask-driver"]);
  });

  it("ask on Saturday only drivers who could still help", () => {
    const drivers = [driver("free"), driver("full", { seats: 1 })];
    const rides = [...saturday.rides, inCar({ id: "taken", driverId: "full" })];
    expect(
      remind(
        { ...saturday, drivers, rides },
        person("free", { isDriver: true, isDriving: true }),
        person("full", { isDriver: true, isDriving: true }),
        person("unanswered", { isDriver: true }),
        person("not-this-week", { isDriver: true, isDriving: false }),
        person("switched-off", { isDriver: true, wantsOpenRides: false }),
        person("rider"),
      ),
    ).toEqual(["free: still-open", "unanswered: still-open"]);
    expect(remind({ now: saturday.now }, person("unanswered", { isDriver: true }))).toEqual([]);
  });

  it("send nothing in the morning, on other days, twice, or for a cancelled Sunday", () => {
    const ada = person("ada");
    expect(remind({ now: at("thu", "07:05") }, ada)).toEqual([]);
    expect(remind({ now: at("fri", "18:05") }, ada)).toEqual([]);
    expect(remind({ ...thursday, told: ["weekly:2026-12-27:ada"] }, ada)).toEqual([]);
    expect(remind({ ...thursday, sunday: { isCancelled: true } }, ada)).toEqual([]);
  });
});

it("gives up on a notice before it stops being true", () => {
  // Saturday 6:15 PM plus this is still Saturday.
  expect(secondsUseful("still-open")).toBeLessThan(5.75 * 60 * 60);
  for (const kind of Object.keys(NOTICE_TEXT) as NoticeKind[]) {
    expect(secondsUseful(kind)).toBeGreaterThan(0);
  }
});

describe("a phone's push address", () => {
  const keys = { p256dh: "x".repeat(87), auth: "x".repeat(22) };
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-by3p.notify.windows.com/w/?token=abc",
  ])("may be %s", (endpoint) => {
    expect(isPushService(endpoint)).toBe(true);
    expect(deviceSchema.safeParse({ endpoint, keys }).success).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/abc",
    "https://someone@fcm.googleapis.com/abc",
    "https://fcm.googleapis.com.example.org/abc",
    "https://examplepush.apple.com/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/abc",
    "javascript:alert(1)",
    "",
  ])("may not be %s", (endpoint) => {
    expect(isPushService(endpoint)).toBe(false);
    expect(deviceSchema.safeParse({ endpoint, keys }).success).toBe(false);
  });
});

it("accepts a code typed with a space", () => {
  expect(codeSchema.parse({ code: " 482 913" })).toEqual({ code: "482913", digits: "" });
  expect(codeSchema.safeParse({ code: "48291" }).success).toBe(false);
});

it("uses the same page colour outside the page as in it", () => {
  expect(readFileSync("app/globals.css", "utf8")).toContain(
    `--color-canvas: ${CANVAS_COLOUR};`,
  );
});

it("runs the scheduled job at 7 AM and 6 PM in Toronto, in only one way", () => {
  const settings = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(settings.crons).toBeUndefined();
  const runs = Object.values(settings.schedules) as Record<string, string>[];
  expect(runs.map(({ schedule }) => schedule)).toEqual(["0 7 * * *", "0 18 * * *"]);
  for (const run of runs) {
    expect(run).toMatchObject({ timezone: "America/Toronto", path: "/api/daily" });
  }
});

it("keeps no pages in the background script", () => {
  const script = readFileSync("lib/service-worker.js", "utf8");
  expect(script).not.toMatch(/caches|"fetch"/);
});
