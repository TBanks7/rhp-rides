import { describe, expect, it } from "vitest";
import {
  addDays,
  currentSunday,
  cutoffMoment,
  formatDay,
  formatTime,
  isPastCutoff,
  torontoDate,
  torontoMoment,
} from "@/lib/dates";

const utc = (text: string) => new Date(`${text}Z`);

describe("which Sunday it is", () => {
  it.each([
    ["Thursday", "2026-12-24T22:30:00", "2026-12-27"],
    // 11:59 PM Saturday in Toronto is already Sunday in UTC.
    ["late Saturday", "2026-12-27T04:59:00", "2026-12-27"],
    ["Sunday morning", "2026-12-27T14:00:00", "2026-12-27"],
    // 11:59 PM Sunday in Toronto is already Monday in UTC.
    ["the last minute of Sunday", "2026-12-28T04:59:00", "2026-12-27"],
    ["the first minute of Monday", "2026-12-28T05:00:00", "2027-01-03"],
    ["the same in summer", "2027-07-05T03:59:00", "2027-07-04"],
    ["just after midnight on Monday in summer", "2027-07-05T04:00:00", "2027-07-11"],
  ])("on %s", (_when, now, expected) => {
    expect(currentSunday(utc(now))).toBe(expected);
  });
});

describe("clocks going forward, Sunday 14 March 2027", () => {
  it("uses winter time before and summer time after", () => {
    expect(torontoMoment("2027-03-14", "01:59")).toEqual(utc("2027-03-14T06:59:00"));
    expect(torontoMoment("2027-03-14", "03:00")).toEqual(utc("2027-03-14T07:00:00"));
    expect(torontoMoment("2027-03-14", "10:00")).toEqual(utc("2027-03-14T14:00:00"));
  });

  it("moves a time that does not exist forward by an hour", () => {
    expect(torontoMoment("2027-03-14", "02:30")).toEqual(utc("2027-03-14T07:30:00"));
  });

  it("keeps the cutoff at 8 PM on Saturday by the clock", () => {
    expect(cutoffMoment("2027-03-14", "20:00")).toEqual(utc("2027-03-14T01:00:00"));
  });
});

describe("clocks going back, Sunday 7 November 2027", () => {
  it("uses summer time before and winter time after", () => {
    expect(torontoMoment("2027-11-07", "00:30")).toEqual(utc("2027-11-07T04:30:00"));
    expect(torontoMoment("2027-11-07", "10:00")).toEqual(utc("2027-11-07T15:00:00"));
  });

  it("takes the first of two matching times", () => {
    expect(torontoMoment("2027-11-07", "01:30")).toEqual(utc("2027-11-07T05:30:00"));
  });

  it("keeps the cutoff at 8 PM on Saturday by the clock", () => {
    expect(cutoffMoment("2027-11-07", "20:00")).toEqual(utc("2027-11-07T00:00:00"));
  });
});

it("turns every hour of two years into a moment and back", () => {
  for (let date = "2026-01-01"; date < "2028-01-01"; date = addDays(date, 1)) {
    for (const hour of ["00", "09", "12", "23"]) {
      const moment = torontoMoment(date, `${hour}:15`);
      expect(torontoDate(moment)).toBe(date);
      expect(currentSunday(moment) >= date).toBe(true);
    }
  }
});

describe("the Saturday cutoff", () => {
  const cutoff = cutoffMoment("2026-12-27", "20:00");

  it("is 8 PM in Toronto", () => {
    expect(cutoff).toEqual(utc("2026-12-27T01:00:00"));
  });

  it("starts exactly on time", () => {
    expect(isPastCutoff(new Date(cutoff.getTime() - 1), cutoff)).toBe(false);
    expect(isPastCutoff(cutoff, cutoff)).toBe(true);
  });
});

describe("words on screen", () => {
  it("writes dates and times the way the spec does", () => {
    expect(formatDay("2026-01-11")).toBe("Sunday, 11 January");
    expect(formatTime("09:15:00")).toBe("9:15\u00a0AM");
    expect(formatTime("00:05")).toBe("12:05\u00a0AM");
    expect(formatTime("12:00")).toBe("12:00\u00a0PM");
    expect(formatTime("20:00")).toBe("8:00\u00a0PM");
  });

  it("moves across the end of a year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
