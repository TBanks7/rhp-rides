/** Proves on a real Postgres that the database itself refuses impossible data. */
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decryptText } from "@/lib/crypto";
import type { Database } from "@/lib/db";
import * as schema from "@/lib/schema";
import { seedDatabase } from "@/scripts/seed";
import { createTestDatabase } from "./setup";

const NOW = new Date("2026-12-24T17:00:00Z");
let db: Database;
let pool: Pool;

beforeAll(async () => {
  ({ db, pool } = await createTestDatabase("schema"));
});
afterAll(() => pool?.end());
beforeEach(() => seedDatabase(db, NOW));

/** Checks that Postgres refused, and that it was for the expected reason. */
async function expectRefused(action: Promise<unknown>, rule: string) {
  const error = await action.then(
    () => undefined,
    (reason: { cause?: { constraint?: string; column?: string } }) => reason,
  );
  expect(error, `nothing stopped it (expected ${rule})`).toBeDefined();
  expect(error?.cause?.constraint ?? error?.cause?.column).toBe(rule);
}

async function first<Row>(rows: PromiseLike<Row[]>): Promise<Row> {
  const [row] = await rows;
  if (!row) throw new Error("Expected a row");
  return row;
}

const leg = (status: (typeof schema.legStatus.enumValues)[number]) =>
  first(db.select().from(schema.rideLegs).where(eq(schema.rideLegs.status, status)).limit(1));
const person = () => first(db.select().from(schema.people).limit(1));
const request = () => first(db.select().from(schema.rideRequests).limit(1));
const service = () => first(db.select().from(schema.services).limit(1));

describe("seed data", () => {
  it("creates 7 drivers, 15 requests and one Sunday, and can run again", async () => {
    await seedDatabase(db, NOW);
    expect(await db.$count(schema.people, sql`driver_status <> 'none'`)).toBe(7);
    expect(await db.$count(schema.rideRequests)).toBe(15);
    expect(await db.$count(schema.landmarks)).toBe(9);
    expect((await service()).serviceDate).toBe("2026-12-27");
  });

  it("uses only phone numbers reserved for fiction, and stores them encrypted", async () => {
    for (const { phoneEncrypted } of await db.select().from(schema.people)) {
      expect(phoneEncrypted).not.toContain("555");
      expect(decryptText(phoneEncrypted!, "person.phone")).toMatch(/^\+1705555 ?01\d\d$/);
    }
  });

  it("never gives a driver more people than seats", async () => {
    const overfull = await db.execute(sql`
      select a.person_id from availability a
      join ride_legs l on l.driver_id = a.person_id and l.service_id = a.service_id
      join ride_requests r on r.id = l.request_id
      where l.status in ('offered', 'confirmed', 'picked_up', 'completed')
      group by a.person_id, a.seats, l.direction, l.trip_number
      having sum(r.headcount) > a.seats`);
    expect(overfull.rows).toEqual([]);
  });

  it("only uses drivers who offered that direction", async () => {
    const mismatched = await db.execute(sql`
      select l.id from ride_legs l
      left join availability a on a.person_id = l.driver_id and a.service_id = l.service_id
      where l.driver_id is not null and not coalesce(
        case l.direction when 'to_church' then a.to_church else a.from_church end, false)`);
    expect(mismatched.rows).toEqual([]);
  });
});

describe("number limits", () => {
  it.each([0, 9])("refuses a group of %i", async (headcount) => {
    await expectRefused(
      db.update(schema.rideRequests).set({ headcount }),
      "ride_requests_headcount_range",
    );
  });

  it.each([0, 8])("refuses %i seats", async (seats) => {
    await expectRefused(
      db.update(schema.availability).set({ seats }),
      "availability_seats_range",
    );
  });

  it("refuses three trips", async () => {
    await expectRefused(
      db.update(schema.availability).set({ maxTrips: 3 }),
      "availability_trips_range",
    );
  });

  it("refuses a yes from a driver with no direction", async () => {
    await expectRefused(
      db.update(schema.availability).set({ toChurch: false, fromChurch: false }),
      "availability_yes_is_complete",
    );
  });
});

describe("rides", () => {
  it.each(["offered", "confirmed", "picked_up", "completed"] as const)(
    "refuses a %s ride with no driver",
    async (status) => {
      const { id } = await leg("open");
      await expectRefused(
        db.update(schema.rideLegs).set({ status }).where(eq(schema.rideLegs.id, id)),
        "ride_legs_driver_matches_status",
      );
    },
  );

  it.each(["open", "held"] as const)("refuses an %s ride that has a driver", async (status) => {
    const { id } = await leg("confirmed");
    await expectRefused(
      db.update(schema.rideLegs).set({ status }).where(eq(schema.rideLegs.id, id)),
      "ride_legs_driver_matches_status",
    );
  });

  it("lets someone cancel one direction and ask again, but not ask twice", async () => {
    const { id, requestId, serviceId, direction } = await leg("open");
    const again = { requestId, serviceId, direction, status: "open" as const };
    await expectRefused(
      db.insert(schema.rideLegs).values(again),
      "ride_legs_one_active_per_direction",
    );
    await db
      .update(schema.rideLegs)
      .set({ status: "cancelled" })
      .where(eq(schema.rideLegs.id, id));
    await db.insert(schema.rideLegs).values(again);
  });

  it("refuses a ride on a different Sunday from its request", async () => {
    const other = await first(
      db
        .insert(schema.services)
        .values({ ...(await service()), id: undefined, serviceDate: "2027-01-03" })
        .returning(),
    );
    const { id } = await leg("open");
    await expectRefused(
      db.update(schema.rideLegs).set({ serviceId: other.id }).where(eq(schema.rideLegs.id, id)),
      "ride_legs_request_same_sunday_fk",
    );
  });

  it("allows one active request each, plus cancelled ones and splits", async () => {
    const { id, serviceId, personId } = await request();
    const another = { serviceId, personId, headcount: 1, adultTravelling: true };
    await expectRefused(
      db.insert(schema.rideRequests).values(another),
      "ride_requests_one_active",
    );
    await db.insert(schema.rideRequests).values({ ...another, splitFromId: id });
    await db.update(schema.rideRequests).set({ cancelledAt: NOW });
    await db.insert(schema.rideRequests).values(another);
  });
});

describe("Sundays and settings", () => {
  it("refuses the same Sunday twice, and any other day", async () => {
    const copy = { ...(await service()), id: undefined };
    await expectRefused(
      db.insert(schema.services).values(copy),
      "services_service_date_unique",
    );
    await expectRefused(
      db.insert(schema.services).values({ ...copy, serviceDate: "2026-12-28" }),
      "services_is_sunday",
    );
  });

  it("creates one row when two people arrive at the same moment", async () => {
    const next = { ...(await service()), id: undefined, serviceDate: "2027-01-03" };
    const insert = () =>
      db.insert(schema.services).values(next).onConflictDoNothing().returning();
    const results = await Promise.all([insert(), insert(), insert(), insert()]);
    expect(results.flat()).toHaveLength(1);
  });

  it("refuses a second settings row", async () => {
    await expectRefused(
      db.insert(schema.appSettings).values({ id: 2 }),
      "app_settings_one_row",
    );
  });
});

describe("people and sessions", () => {
  it("lets a family share a phone number", async () => {
    const { firstName, lastName, phoneEncrypted, phoneLookup } = await person();
    await db.insert(schema.people).values({ firstName, lastName, phoneEncrypted, phoneLookup });
  });

  it("refuses a person with no phone unless they were erased", async () => {
    await expectRefused(
      db.insert(schema.people).values({ firstName: "Ada", lastName: "Example" }),
      "people_present_or_erased",
    );
  });

  it("refuses to call someone erased while details remain", async () => {
    await expectRefused(
      db.update(schema.people).set({ erasedAt: NOW }),
      "people_erased_is_empty",
    );
    const { id } = await person();
    const empty = {
      erasedAt: NOW,
      firstName: null,
      lastName: null,
      phoneEncrypted: null,
      phoneLookup: null,
      addressEncrypted: null,
    };
    await db.update(schema.people).set(empty).where(eq(schema.people.id, id));
    expect(await db.$count(schema.people, and(isNull(schema.people.phoneEncrypted)))).toBe(1);
  });

  it("ties coordinator sessions to a password and personal ones to a person", async () => {
    const session = { expiresAt: NOW };
    await expectRefused(
      db.insert(schema.sessions).values({ ...session, tokenHash: "a", role: "coordinator" }),
      "sessions_role_matches",
    );
    await expectRefused(
      db.insert(schema.sessions).values({ ...session, tokenHash: "b", role: "person" }),
      "sessions_role_matches",
    );
    await db
      .insert(schema.sessions)
      .values({ ...session, tokenHash: "c", role: "coordinator", passwordFingerprint: "x" });
  });

  it("removes a device's notifications when its session ends", async () => {
    const { id: personId } = await person();
    const session = await first(
      db
        .insert(schema.sessions)
        .values({ tokenHash: "d", role: "person", personId, expiresAt: NOW })
        .returning(),
    );
    await db.insert(schema.pushSubscriptions).values({
      sessionId: session.id,
      personId,
      role: "person",
      endpointEncrypted: "x",
      endpointHash: "x",
      keysEncrypted: "x",
    });
    await db.delete(schema.sessions).where(eq(schema.sessions.id, session.id));
    expect(await db.$count(schema.pushSubscriptions)).toBe(0);
  });
});
