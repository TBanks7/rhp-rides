/**
 * The notification rules from SPEC.md 9.3 and 18.8: who hears what, when, and
 * in which words.
 *
 * Everything here is a plain function: how this Sunday stands now and what
 * people were already told go in, and the notices to send come out. No database
 * and no clock, so each rule is easy to read and test. lib/news.ts runs them.
 *
 * Working from "how things stand" has two benefits. No change to a ride can be
 * forgotten, whichever screen it came from. And a notice held overnight is only
 * sent in the morning if it is still true.
 */
import { addDays, torontoDate, torontoTime, weekday } from "./dates";
import {
  goesThatWay,
  mostFree,
  openDirections,
  type Car,
  type Direction,
  type LegStatus,
  type SundayTimes,
} from "./rides";

/**
 * Every sentence a notice can hold. They appear on locked screens, so there is
 * never a name, phone number, address, note or link in one.
 */
export const NOTICE_TEXT = {
  "ride-confirmed": "You have a driver for Sunday. Tap for details.",
  "driver-lost": "We’re finding you another driver.",
  "driver-coming": "Your driver is on the way.",
  "ride-offered": "Could you help with a ride on Sunday?",
  "ride-changed": "A ride has changed. Tap to see.",
  "ride-added": "A ride was added to your car. Tap to see.",
  "ride-removed": "A ride was taken out of your car. Tap to see.",
  "needs-new-driver": "A ride needs a new driver.",
  "offer-answered": "A driver replied to your offer.",
  "needs-attention": "A request needs your attention.",
  "driver-waiting": "A new driver is waiting for approval.",
  "driver-approved": "You’re approved to drive. Thank you!",
  "sunday-cancelled": "There are no rides this Sunday. Tap to see.",
  "times-changed": "This Sunday’s times have changed. Tap to see.",
  "ask-rider": "Need a ride this Sunday? Tap to answer.",
  "ask-driver": "Can you drive this Sunday? Even one seat helps.",
  "rider-ready": (place: string | null) =>
    `Your rider ${place ? `near ${place} ` : ""}is ready.`,
  "open-rides": (people: number, place: string | null) =>
    `${people === 1 ? "1 person" : `${people} people`} ${place ? `near ${place} ` : ""}${people === 1 ? "needs" : "need"} a ride on Sunday.`,
  "still-open": (people: number) =>
    `${people === 1 ? "1 person still needs" : `${people} people still need`} a ride tomorrow. Can you help?`,
} as const;

export type NoticeKind = keyof typeof NOTICE_TEXT;

export type Notice = {
  /** A person's ID, or the coordinator. */
  to: string;
  kind: NoticeKind;
  text: string;
  /**
   * Which phones may get it. "driver" means approved now, on a phone that has
   * opened that driver's private link.
   */
  as: "person" | "driver" | "coordinator";
  /** Where tapping it leads. */
  opens: "/" | "/ride" | "/drive" | "/board" | "/board/people";
  /** What this tells them, so that nobody is told twice. */
  keys: string[];
};

export const COORDINATOR = "coordinator";

// ---------------------------------------------------------------- What the rules look at

/** One ride, with only the facts the rules need. */
export type NewsRide = {
  id: string;
  requestId: string;
  riderId: string;
  direction: Direction;
  status: LegStatus;
  tripNumber: number | null;
  driverId: string | null;
  lastDriverId: string | null;
  headcount: number;
  zone: string | null;
  landmarkName: string | null;
  adultTravelling: boolean;
  addedByCoordinator: boolean;
  /** The coordinator, not a driver, last put this ride in a car or took it out. */
  byCoordinator: boolean;
  requestedAt: Date;
  requestCancelledAt: Date | null;
  confirmedAt: Date | null;
  offeredAt: Date | null;
  offerDeclinedAt: Date | null;
  releasedAt: Date | null;
  detailsChangedAt: Date | null;
  riderReadyAt: Date | null;
  onMyWayAt: Date | null;
};

/** An approved driver who has answered for this Sunday. */
export type NewsDriver = {
  id: string;
  /** Null when they said "Not this week". */
  car: Car | null;
  zone: string | null;
  answeredAt: Date;
  /** Their choice on "My details". */
  wantsOpenRides: boolean;
  /** When they last heard about a new open ride. */
  lastOpenNotice: Date | null;
};

export type SundayNews = {
  now: Date;
  sunday: SundayTimes & {
    id: string;
    cancelledAt: Date | null;
    timesChangedAt: Date | null;
  };
  rides: NewsRide[];
  drivers: NewsDriver[];
  /** People waiting to be approved. */
  waiting: { id: string; since: Date }[];
  /** Drivers approved lately. */
  approved: { id: string; since: Date }[];
  /** Keys already recorded. */
  told: Set<string>;
};

export type Plan = {
  send: Notice[];
  /** Announcements to record without sending, so that they are not sent later. */
  settled: string[];
};

// ---------------------------------------------------------------- Quiet hours

/** 9 PM to 7 AM in Toronto. */
export function isQuiet(now: Date): boolean {
  const time = torontoTime(now);
  return time >= "21:00" || time < "07:00";
}

/** For someone's own ride: on the Sunday itself, only until 6 AM (18.8). */
export function isQuietForOwnRide(now: Date, sundayDate: string): boolean {
  return torontoDate(now) === sundayDate ? torontoTime(now) < "06:00" : isQuiet(now);
}

const THREE_HOURS = 3 * 60 * 60 * 1000;

// ---------------------------------------------------------------- Which drivers to tell

/** An open ride that drivers may see and could still do. */
function isUpForTaking(ride: NewsRide, possible: Direction[]): boolean {
  return ride.status === "open" && ride.adultTravelling && possible.includes(ride.direction);
}

/**
 * Drivers with room for a ride: those in the same part of town, or everyone
 * with room when nobody there has any.
 */
export function driversFor(
  ride: NewsRide,
  drivers: NewsDriver[],
  rides: NewsRide[],
): NewsDriver[] {
  const withRoom = drivers.filter(
    ({ id, car, wantsOpenRides }) =>
      car &&
      wantsOpenRides &&
      id !== ride.riderId &&
      // They just gave it back or turned it down.
      id !== ride.lastDriverId &&
      mostFree(
        car,
        rides.filter((each) => each.driverId === id),
        ride.direction,
      ) >= ride.headcount,
  );
  const near = withRoom.filter(({ zone }) => zone !== null && zone === ride.zone);
  return near.length > 0 ? near : withRoom;
}

/** "2 people near Trent University": people once each, and a place only if they share one. */
function describe(rides: NewsRide[]) {
  const requests = new Map(rides.map((ride) => [ride.requestId, ride]));
  const places = new Set([...requests.values()].map((ride) => ride.landmarkName));
  return {
    people: [...requests.values()].reduce((total, ride) => total + ride.headcount, 0),
    place: places.size === 1 ? ([...places][0] ?? null) : null,
  };
}

// ---------------------------------------------------------------- After a change

/** Everything people should hear now, given how this Sunday stands. */
export function planNews(news: SundayNews): Plan {
  const { now, sunday, rides, drivers, told } = news;
  const found: Notice[] = [];
  const settled: string[] = [];
  const add = (notice: Notice) => {
    const keys = notice.keys.filter((key) => !told.has(key));
    if (keys.length > 0) found.push({ ...notice, keys });
  };
  const at = (moment: Date) => moment.toISOString();

  // ------------------------------ Drivers and the coordinator, any week
  if (!isQuiet(now)) {
    for (const { id, since } of news.waiting) {
      add({
        ...toCoordinator("driver-waiting", `waiting:${id}:${at(since)}`),
        opens: "/board/people",
      });
    }
    for (const { id, since } of news.approved) {
      // To any of their phones: this is what tells them to look for their link.
      add({ ...toDriver(id, "driver-approved", `approved:${id}:${at(since)}`), as: "person" });
    }
  }

  const canTellOwn = !isQuietForOwnRide(now, sunday.date);

  // ------------------------------ The whole Sunday
  if (sunday.isCancelled) {
    const since = sunday.cancelledAt;
    // One notice each, instead of one for every ride that went with it.
    settled.push(
      ...rides.flatMap((ride) => changedKey(ride) ?? []).filter((key) => !told.has(key)),
    );
    if (since && canTellOwn) {
      const key = (id: string) => `cancelled:${sunday.id}:${at(since)}:${id}`;
      for (const ride of rides) {
        // The same moment means the same cause. Others had cancelled already.
        if (ride.requestCancelledAt?.getTime() !== since.getTime()) continue;
        add(toRider(ride.riderId, "sunday-cancelled", key(ride.riderId)));
      }
      for (const { id, car, answeredAt } of drivers) {
        if (car && answeredAt < since) add(toDriver(id, "sunday-cancelled", key(id)));
      }
    }
    return { send: together(found), settled };
  }
  if (sunday.timesChangedAt && canTellOwn) {
    const since = sunday.timesChangedAt;
    const key = (id: string) => `times:${sunday.id}:${at(since)}:${id}`;
    // Only people who answered before the change. Everyone else saw the new times.
    for (const ride of rides) {
      if (ride.status === "cancelled" || ride.requestedAt >= since) continue;
      add(toRider(ride.riderId, "times-changed", key(ride.riderId)));
    }
    for (const { id, car, answeredAt } of drivers) {
      if (car && answeredAt < since) add(toDriver(id, "times-changed", key(id)));
    }
  }

  // ------------------------------ Each ride
  const possible = openDirections(sunday, now);
  for (const ride of rides) {
    const { id, riderId, driverId, lastDriverId, byCoordinator } = ride;
    const isWaiting = ride.status === "open" || ride.status === "held";

    if (canTellOwn) {
      if (ride.status === "confirmed" && driverId) {
        if (ride.confirmedAt) {
          const since = at(ride.confirmedAt);
          add(toRider(riderId, "ride-confirmed", `confirmed:${id}:${since}`));
          if (byCoordinator && !ride.offeredAt) {
            add(toDriver(driverId, "ride-added", `added:${id}:${since}`));
          }
        }
        if (ride.riderReadyAt) {
          add({
            ...toDriver(driverId, "rider-ready", `ready:${id}:${at(ride.riderReadyAt)}`),
            text: NOTICE_TEXT["rider-ready"](ride.landmarkName),
          });
        }
        if (ride.onMyWayAt) {
          add(toRider(riderId, "driver-coming", `coming:${id}:${at(ride.onMyWayAt)}`));
        }
      }
      if (ride.status === "offered" && driverId && ride.offeredAt) {
        add(toDriver(driverId, "ride-offered", `offered:${id}:${at(ride.offeredAt)}`));
      }
      const changed = changedKey(ride);
      const theirDriver = driverId ?? lastDriverId;
      if (changed && theirDriver) add(toDriver(theirDriver, "ride-changed", changed));

      if (isWaiting && ride.releasedAt) {
        const since = at(ride.releasedAt);
        add(toRider(riderId, "driver-lost", `lost:${id}:${since}`));
        if (byCoordinator && lastDriverId && !ride.offerDeclinedAt) {
          add(toDriver(lastDriverId, "ride-removed", `removed:${id}:${since}`));
        }
        if (isUpForTaking(ride, possible) && !told.has(`replace:${id}:${since}`)) {
          for (const driver of driversFor(ride, drivers, rides)) {
            add(toDriver(driver.id, "needs-new-driver", `replace:${id}:${since}:${driver.id}`));
          }
          // Recorded for the ride as well, so a driver who becomes free later is not told.
          settled.push(`replace:${id}:${since}`);
        }
      }
    }

    // The coordinator hears at any hour, but not about what they did themselves.
    if (isWaiting && ride.releasedAt && !byCoordinator) {
      add(toCoordinator("needs-new-driver", `released:${id}:${at(ride.releasedAt)}`));
    }
    const answeredAt = isWaiting ? ride.offerDeclinedAt : ride.offeredAt && ride.confirmedAt;
    if (answeredAt && ride.status !== "cancelled") {
      add(toCoordinator("offer-answered", `answered:${id}:${at(answeredAt)}`));
    }
    const isNewToThem = !ride.addedByCoordinator || ride.detailsChangedAt !== null;
    if (ride.status === "held" && !ride.releasedAt && !ride.offerDeclinedAt && isNewToThem) {
      const why = ride.adultTravelling ? "late" : "no-adult";
      add(toCoordinator("needs-attention", `held:${id}:${why}`));
    }
  }

  // ------------------------------ New open rides, for the drivers who could take them
  const upForTaking = rides.filter((ride) => isUpForTaking(ride, possible));
  const isNew = (ride: NewsRide) => !ride.releasedAt && !told.has(`open:${ride.id}`);
  const newRides = upForTaking.filter(isNew);
  // Recorded even when it is too late in the evening to tell anyone. These are
  // not sent the next morning, because the list is in the app.
  settled.push(...newRides.map((ride) => `open:${ride.id}`));
  if (!isQuiet(now)) {
    for (const driver of drivers) {
      const last = driver.lastOpenNotice;
      if (last && now.getTime() - last.getTime() < THREE_HOURS) continue;
      const suits = (ride: NewsRide) => driversFor(ride, drivers, rides).includes(driver);
      if (!newRides.some(suits)) continue;
      const { people, place } = describe(upForTaking.filter(suits));
      add({
        ...toDriver(driver.id, "open-rides", `open-rides:${driver.id}:${at(now)}`),
        text: NOTICE_TEXT["open-rides"](people, place),
      });
    }
  }
  return { send: together(found), settled };
}

/** Set when the rider changed or cancelled a ride that a driver had. */
function changedKey(ride: NewsRide): string | null {
  const { id, status, confirmedAt, detailsChangedAt, driverId, lastDriverId } = ride;
  if (status === "cancelled") return driverId && confirmedAt ? `changed:${id}:cancelled` : null;
  if (!detailsChangedAt) return null;
  if (status === "confirmed") return `changed:${id}:${detailsChangedAt.toISOString()}`;
  // It went back to the coordinator, because no adult is travelling now.
  const wasLost = status === "held" && !ride.releasedAt && !ride.offerDeclinedAt;
  return wasLost && lastDriverId ? `changed:${id}:lost:${lastDriverId}` : null;
}

type PlainKind = {
  [Kind in NoticeKind]: (typeof NOTICE_TEXT)[Kind] extends string ? Kind : never;
}[NoticeKind];

/** The usual shape of a notice. Kinds that count people replace the text afterwards. */
function make(kind: NoticeKind, key: string) {
  const text = NOTICE_TEXT[kind];
  return { kind, keys: [key], text: typeof text === "string" ? text : "" };
}
const toRider = (to: string, kind: PlainKind, key: string): Notice => ({
  ...make(kind, key),
  to,
  as: "person",
  opens: "/ride",
});
const toDriver = (to: string, kind: NoticeKind, key: string): Notice => ({
  ...make(kind, key),
  to,
  as: "driver",
  opens: "/drive",
});
const toCoordinator = (kind: PlainKind, key: string): Notice => ({
  ...make(kind, key),
  to: COORDINATOR,
  as: "coordinator",
  opens: "/board",
});

/** One notice for "to church" and "home", or for several riders at once. */
function together(notices: Notice[]): Notice[] {
  const byText = new Map<string, Notice>();
  for (const notice of notices) {
    const same = `${notice.to} ${notice.text}`;
    const first = byText.get(same);
    if (first) first.keys.push(...notice.keys);
    else byText.set(same, { ...notice, keys: [...notice.keys] });
  }
  return [...byText.values()];
}

// ---------------------------------------------------------------- Reminders

/** Someone the evening reminders could go to. */
export type Regular = {
  id: string;
  isDriver: boolean;
  /** They have asked for a ride before. */
  isRider: boolean;
  lastActiveAt: Date;
  wantsReminder: boolean;
  wantsOpenRides: boolean;
  /** This Sunday: a ride, a cancelled ride or "Not this week". */
  hasAnsweredRiding: boolean;
  isRiding: boolean;
  /** Null when they have not said whether they can drive. */
  isDriving: boolean | null;
};

const EIGHT_WEEKS = 8 * 7;

/**
 * What the evening run sends: a question on Thursday, and on Saturday the rides
 * that still have no driver. Nothing on other days or in quiet hours.
 */
export function planReminders(
  news: Pick<SundayNews, "now" | "sunday" | "rides" | "drivers" | "told">,
  regulars: Regular[],
): Notice[] {
  const { now, sunday, rides, drivers, told } = news;
  const today = torontoDate(now);
  if (sunday.isCancelled || isQuiet(now) || torontoTime(now) < "17:00") return [];
  const isNew = (notice: Notice) => notice.keys.every((key) => !told.has(key));

  if (weekday(today) === 4) {
    const eightWeeksAgo = addDays(today, -EIGHT_WEEKS);
    return regulars
      .flatMap((person): Notice[] => {
        if (!person.wantsReminder) return [];
        const key = `weekly:${sunday.date}:${person.id}`;
        // A driver gets one question, not two. The home page asks both.
        if (person.isDriver) {
          if (person.isDriving !== null || person.isRiding) return [];
          return [{ ...toDriver(person.id, "ask-driver", key), opens: "/" }];
        }
        if (!person.isRider || person.hasAnsweredRiding) return [];
        if (torontoDate(person.lastActiveAt) < eightWeeksAgo) return [];
        return [{ ...toRider(person.id, "ask-rider", key), opens: "/" }];
      })
      .filter(isNew);
  }

  if (weekday(today) === 6) {
    const possible = openDirections(sunday, now);
    const open = rides.filter((ride) => isUpForTaking(ride, possible));
    return regulars
      .flatMap((person): Notice[] => {
        if (!person.isDriver || !person.wantsOpenRides || person.isDriving === false) return [];
        // Not their own ride, and nothing for a car that is already full.
        const others = open.filter((ride) => ride.riderId !== person.id);
        const car = drivers.find((driver) => driver.id === person.id)?.car;
        const inCar = rides.filter((ride) => ride.driverId === person.id);
        const canHelp = car
          ? others.some(
              ({ direction }) =>
                goesThatWay(car, direction) && mostFree(car, inCar, direction) > 0,
            )
          : !person.isRiding && others.length > 0;
        if (!canHelp) return [];
        const { people } = describe(others);
        const key = `still-open:${sunday.date}:${person.id}`;
        return [
          {
            ...toDriver(person.id, "still-open", key),
            text: NOTICE_TEXT["still-open"](people),
          },
        ];
      })
      .filter(isNew);
  }
  return [];
}

/** Seconds before a push service should give up on an old notice. */
export function secondsUseful(kind: NoticeKind): number {
  const HOUR = 60 * 60;
  if (kind === "driver-coming" || kind === "rider-ready") return HOUR;
  // Says "tomorrow", so it must not arrive after midnight.
  if (kind === "still-open") return 5 * HOUR;
  return 24 * HOUR;
}
