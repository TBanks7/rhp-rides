import { describe, expect, it } from "vitest";
import {
  defaultTimesSchema,
  formatPhone,
  normalisePhone,
  parseForm,
  personSchema,
  rideSchema,
} from "@/lib/validation";

function formWith(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

describe("phone numbers", () => {
  it.each([
    ["705-555-0111", "+17055550111"],
    ["(705) 555 0111", "+17055550111"],
    ["705.555.0111", "+17055550111"],
    ["1 705 555 0111", "+17055550111"],
    ["+1 705 555 0111", "+17055550111"],
    ["001 705 555 0111", "+17055550111"],
    ["+234 803 555 0111", "+2348035550111"],
    ["+44 20 7946 0111", "+442079460111"],
  ])("%s", (typed, expected) => expect(normalisePhone(typed)).toBe(expected));

  it.each(["", "705-555-01", "555-0111", "0803 555 0111", "abc", "+1 705 555", "+0123456789"])(
    "refuses %j",
    (typed) => expect(normalisePhone(typed)).toBeUndefined(),
  );

  it("shows local numbers in the usual way and leaves others alone", () => {
    expect(formatPhone("+17055550111")).toBe("705-555-0111");
    expect(formatPhone("+2348035550111")).toBe("+2348035550111");
  });
});

describe("forms", () => {
  it("tidies names and removes hidden characters", () => {
    const { data } = parseForm(
      personSchema,
      formWith({ firstName: "  Ada\n\u0000 Joy ", lastName: "Example", phone: "7055550111" }),
    );
    expect(data).toEqual({ firstName: "Ada Joy", lastName: "Example", phone: "+17055550111" });
  });

  it("gives one helpful message for each problem", () => {
    const { errors } = parseForm(
      personSchema,
      formWith({ firstName: " ", lastName: "x".repeat(51), phone: "12" }),
    );
    expect(errors).toEqual({
      firstName: "Enter your first name",
      lastName: "Use 50 letters or fewer",
      phone: "Enter a 10-digit phone number, or start with + and the country code",
    });
  });

  const ride = {
    landmarkId: "unsure",
    address: "1 Example Street",
    headcount: "2",
    direction: "both",
    readyFrom: "09:15",
    carSeat: "none",
    adultTravelling: "yes",
  };
  it("reads a whole ride", () => {
    expect(parseForm(rideSchema, formWith(ride)).data).toEqual({
      landmarkId: null,
      address: "1 Example Street",
      unit: "",
      headcount: 2,
      direction: "both",
      readyFrom: "09:15",
      carSeat: "none",
      adultTravelling: true,
      note: "",
    });
  });
  it.each([
    ["headcount", "0"],
    ["headcount", "9"],
    ["headcount", "2.5"],
    ["direction", "sideways"],
    ["readyFrom", "25:00"],
    ["landmarkId", "somewhere"],
    ["adultTravelling", ""],
    ["note", "x".repeat(201)],
    ["address", "1"],
  ])("refuses %s = %j", (name, value) => {
    const { errors } = parseForm(rideSchema, formWith({ ...ride, [name]: value }));
    expect(Object.keys(errors ?? {})).toEqual([name]);
  });

  it("keeps the pickup window in order", () => {
    const times = { serviceTime: "10:00", pickupStart: "09:00", pickupEnd: "10:00" };
    const check = (change: object) =>
      parseForm(
        defaultTimesSchema,
        formWith({ ...times, cutoffTime: "20:00", ...change } as Record<string, string>),
      ).errors;
    expect(check({})).toBeUndefined();
    expect(check({ pickupEnd: "09:00" })).toHaveProperty("pickupEnd");
    expect(check({ pickupEnd: "10:15" })).toHaveProperty("pickupEnd");
  });
});
