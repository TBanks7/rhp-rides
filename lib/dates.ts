/**
 * Toronto time helpers.
 *
 * Servers run in UTC, but every time people see is Toronto time. The clocks
 * change on a Sunday, which is exactly when this app matters, so nothing here
 * assumes that a day has 24 hours.
 *
 * Dates are plain "YYYY-MM-DD" text and clock times are "HH:MM" text. Only a
 * real moment, such as the cutoff, is a Date.
 */
const TORONTO = "America/Toronto";

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TORONTO,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** What a Toronto wall clock and calendar show at a given moment. */
function torontoClock(moment: Date) {
  const parts = Object.fromEntries(
    partsFormat.formatToParts(moment).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    seconds: `${parts.second}`,
  };
}

/** Today's date in Toronto. */
export function torontoDate(moment: Date): string {
  return torontoClock(moment).date;
}

/** What a Toronto clock shows at a moment, such as "20:00". */
export function torontoTime(moment: Date): string {
  return torontoClock(moment).time;
}

/** Day of the week for a calendar date, where 0 is Sunday. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Moves a calendar date by whole days. Works in UTC, where days never vary. */
export function addDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/**
 * The Sunday the app is about. On a Sunday that is today, until midnight, so
 * people can still arrange a ride home.
 */
export function currentSunday(moment: Date): string {
  const today = torontoDate(moment);
  return addDays(today, (7 - weekday(today)) % 7);
}

/** How far Toronto is from UTC at a moment, in milliseconds (negative). */
function torontoOffset(moment: Date): number {
  const { date, time, seconds } = torontoClock(moment);
  const wholeSeconds = Math.floor(moment.getTime() / 1000) * 1000;
  return Date.parse(`${date}T${time}:${seconds}Z`) - wholeSeconds;
}

/**
 * The real moment when a Toronto clock shows this date and time.
 *
 * Twice a year this is not straightforward. When clocks go forward, 2:30 AM
 * does not exist, so we give 3:30 AM. When they go back, 1:30 AM happens
 * twice, so we give the first.
 */
export function torontoMoment(date: string, time: string): Date {
  const asIfUtc = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  const firstOffset = torontoOffset(new Date(asIfUtc));
  const first = new Date(asIfUtc - firstOffset);
  const secondOffset = torontoOffset(first);
  if (secondOffset === firstOffset) return first;

  // The first guess landed on the other side of a clock change. Use the
  // corrected one, unless the requested time does not exist at all.
  const second = new Date(asIfUtc - secondOffset);
  return torontoOffset(second) === secondOffset ? second : first;
}

/** When requests for a Sunday count as late: the day before, at the cutoff time. */
export function cutoffMoment(serviceDate: string, cutoffTime: string): Date {
  return torontoMoment(addDays(serviceDate, -1), cutoffTime);
}

/** True from the cutoff onwards. */
export function isPastCutoff(now: Date, cutoffAt: Date): boolean {
  return now.getTime() >= cutoffAt.getTime();
}

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** "2027-01-10" becomes "Sunday, 10 January". */
export function formatDay(date: string): string {
  const parts = Object.fromEntries(
    dayFormat
      .formatToParts(new Date(`${date}T00:00:00Z`))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}

/**
 * "09:15" becomes "9:15 AM". Also accepts the "09:15:00" that Postgres returns.
 * The space is a non-breaking one, so "AM" never wraps onto a line by itself.
 */
export function formatTime(time: string): string {
  const [hours = "0", minutes = "00"] = time.split(":");
  const hour = Number(hours);
  return `${hour % 12 || 12}:${minutes}\u00a0${hour < 12 ? "AM" : "PM"}`;
}
