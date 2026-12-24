/**
 * Fills a database with an invented Sunday: 7 drivers and 15 requests.
 *
 *   npm run db:seed
 *
 * EVERYONE HERE IS MADE UP. Phone numbers use 705-555-01xx, a range reserved
 * for fiction. Never add real names, numbers or addresses to this file.
 */
import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { encryptText, phoneLookup } from "../lib/crypto";
import { cutoffMoment, currentSunday } from "../lib/dates";
import { createDatabase, type Database } from "../lib/db";
import { STARTER_LANDMARKS } from "../lib/landmarks";
import * as schema from "../lib/schema";

type Driver = {
  name: [string, string];
  from: string;
  seats: number;
  status?: "approved" | "pending";
  /** Left out when the driver has not answered for this Sunday. */
  answer?: { toChurch: boolean; fromChurch: boolean; trips?: number };
};

const DRIVERS: Driver[] = [
  {
    name: ["Ben", "Sample"],
    from: "Trent University",
    seats: 4,
    answer: { toChurch: true, fromChurch: true },
  },
  {
    name: ["Grace", "Example"],
    from: "Lansdowne Place Mall",
    seats: 3,
    answer: { toChurch: true, fromChurch: true, trips: 2 },
  },
  {
    name: ["Tunde", "Placeholder"],
    from: "Severn Court",
    seats: 6,
    answer: { toChurch: true, fromChurch: false },
  },
  {
    name: ["Ruth", "Demo"],
    from: "Peterborough Lift Lock",
    seats: 2,
    answer: { toChurch: false, fromChurch: true },
  },
  {
    name: ["Samuel", "Testing"],
    from: "Portage Place",
    seats: 4,
    answer: { toChurch: true, fromChurch: true },
  },
  { name: ["Esther", "Mockup"], from: "Downtown bus terminal", seats: 3 },
  { name: ["Daniel", "Fictional"], from: "Severn Court", seats: 4, status: "pending" },
];

type Leg = {
  status: (typeof schema.legStatus.enumValues)[number];
  /** Position in DRIVERS. */
  driver?: number;
  /** The driver backed out, so this ride needs a new one. */
  released?: boolean;
};

type Rider = {
  name: [string, string];
  /** Left out for "I'm not sure". */
  near?: string;
  people: number;
  ready?: string;
  to?: Leg;
  from?: Leg;
  late?: boolean;
  noAdult?: boolean;
  carSeat?: "bringing" | "needed";
  note?: string;
  source?: "coordinator";
};

const open: Leg = { status: "open" };
const held: Leg = { status: "held" };
const confirmed = (driver: number): Leg => ({ status: "confirmed", driver });

const RIDERS: Rider[] = [
  {
    name: ["Ada", "Example"],
    near: "Trent University",
    people: 2,
    ready: "09:15",
    to: confirmed(0),
    from: confirmed(0),
  },
  {
    name: ["Joy", "Sample"],
    near: "Trent University",
    people: 1,
    ready: "09:15",
    to: confirmed(0),
    from: open,
  },
  {
    name: ["Peter", "Placeholder"],
    near: "Lansdowne Place Mall",
    people: 2,
    ready: "09:00",
    to: confirmed(1),
    from: confirmed(1),
  },
  {
    name: ["Mercy", "Demo"],
    near: "Lansdowne Place Mall",
    people: 1,
    ready: "09:30",
    to: { status: "offered", driver: 1 },
    from: open,
  },
  {
    name: ["David", "Mockup"],
    near: "Severn Court",
    people: 3,
    ready: "09:15",
    to: confirmed(2),
    from: open,
    carSeat: "bringing",
  },
  {
    name: ["Lola", "Testing"],
    near: "Severn Court",
    people: 1,
    ready: "09:30",
    to: { status: "open", released: true },
    from: open,
  },
  {
    name: ["Femi", "Fictional"],
    near: "Peterborough Lift Lock",
    people: 1,
    from: confirmed(3),
  },
  {
    name: ["Hannah", "Example"],
    near: "Portage Place",
    people: 4,
    ready: "09:00",
    to: open,
    from: open,
    carSeat: "needed",
  },
  {
    name: ["Isaac", "Sample"],
    near: "Portage Place",
    people: 1,
    ready: "09:45",
    to: confirmed(4),
  },
  {
    name: ["Naomi", "Placeholder"],
    near: "Downtown bus terminal",
    people: 2,
    ready: "09:15",
    to: open,
    from: open,
    note: "Please come to the side door.",
  },
  {
    name: ["Caleb", "Demo"],
    near: "Fleming College (Sutherland Campus)",
    people: 1,
    ready: "09:30",
    to: open,
    from: open,
  },
  { name: ["Miriam", "Mockup"], people: 1, ready: "09:30", to: open },
  {
    name: ["Joel", "Testing"],
    near: "Peterborough Regional Health Centre",
    people: 2,
    ready: "09:30",
    to: held,
    from: held,
    noAdult: true,
  },
  {
    name: ["Tola", "Fictional"],
    near: "Peterborough Memorial Centre",
    people: 1,
    ready: "09:30",
    to: held,
    from: held,
    late: true,
  },
  {
    name: ["Rose", "Example"],
    near: "Downtown bus terminal",
    people: 1,
    ready: "09:00",
    to: open,
    from: open,
    source: "coordinator",
  },
];

/** Decides whether seeding is allowed. Exported so that it can be tested. */
export function assertSafeToSeed(
  env: Record<string, string | undefined>,
  allowRemote: boolean,
): { isLocal: boolean } {
  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production") {
    throw new Error("Refusing to seed: this is a production environment.");
  }
  const host = new URL(env.DATABASE_URL ?? "").hostname;
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(host);
  if (!isLocal && !allowRemote) {
    throw new Error(
      "Refusing to seed a database that is not on this computer. For an empty preview database, add: -- --allow-remote",
    );
  }
  return { isLocal };
}

/** Replaces everything in the database with the invented Sunday. */
export async function seedDatabase(db: Database, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`truncate ${schema.services}, ${schema.appSettings}, ${schema.landmarks}, ${schema.people}, ${schema.rateLimits} cascade`,
    );
    await tx.insert(schema.appSettings).values({});

    const landmarks = await tx
      .insert(schema.landmarks)
      .values(
        STARTER_LANDMARKS.map(([name, zone], index) => ({ name, zone, sortOrder: index })),
      )
      .returning();
    const landmarkId = (name?: string) =>
      landmarks.find((landmark) => landmark.name === name)?.id ?? null;

    const serviceDate = currentSunday(now);
    const [service] = await tx
      .insert(schema.services)
      .values({
        serviceDate,
        serviceTime: "10:00",
        pickupStart: "09:00",
        pickupEnd: "10:00",
        cutoffAt: cutoffMoment(serviceDate, "20:00"),
      })
      .returning();
    if (!service) throw new Error("The Sunday was not created");

    // Drivers get 0101 to 0107 and riders get 0111 to 0125.
    const contact = (last: number) => {
      const phone = `+170555501${String(last).padStart(2, "0")}`;
      return {
        phoneEncrypted: encryptText(phone, "person.phone"),
        phoneLookup: phoneLookup(phone),
      };
    };

    const drivers = await tx
      .insert(schema.people)
      .values(
        DRIVERS.map((driver, index) => ({
          firstName: driver.name[0],
          lastName: driver.name[1],
          ...contact(index + 1),
          driverStatus: driver.status ?? ("approved" as const),
          approvedAt: driver.status === "pending" ? null : now,
          usualSeats: driver.seats,
          drivesFromLandmarkId: landmarkId(driver.from),
          consentedAt: now,
          driverAgreedAt: now,
        })),
      )
      .returning({ id: schema.people.id });

    await tx.insert(schema.availability).values(
      DRIVERS.flatMap((driver, index) => {
        const personId = drivers[index]?.id;
        if (!driver.answer || !personId) return [];
        return {
          serviceId: service.id,
          personId,
          isAvailable: true,
          seats: driver.seats,
          landmarkId: landmarkId(driver.from),
          toChurch: driver.answer.toChurch,
          fromChurch: driver.answer.fromChurch,
          maxTrips: driver.answer.trips ?? 1,
        };
      }),
    );

    for (const [index, rider] of RIDERS.entries()) {
      const address = `${index + 1} Example Street`;
      const [person] = await tx
        .insert(schema.people)
        .values({
          firstName: rider.name[0],
          lastName: rider.name[1],
          ...contact(index + 11),
          addressEncrypted: encryptText(address, "person.address"),
          landmarkId: landmarkId(rider.near),
          usualHeadcount: rider.people,
          usualDirection:
            rider.to && rider.from ? "both" : rider.to ? "to_church" : "from_church",
          // Someone added over the phone has not ticked the consent box.
          consentedAt: rider.source === "coordinator" ? null : now,
        })
        .returning({ id: schema.people.id });
      if (!person) throw new Error("A rider was not created");

      const [request] = await tx
        .insert(schema.rideRequests)
        .values({
          serviceId: service.id,
          personId: person.id,
          headcount: rider.people,
          readyFrom: rider.ready ?? null,
          landmarkId: landmarkId(rider.near),
          addressEncrypted: encryptText(address, "request.address"),
          carSeat: rider.carSeat ?? "none",
          adultTravelling: !rider.noAdult,
          noteEncrypted: rider.note ? encryptText(rider.note, "request.note") : null,
          isLate: rider.late ?? false,
          source: rider.source ?? "rider",
        })
        .returning({ id: schema.rideRequests.id });
      if (!request) throw new Error("A request was not created");

      const legs = [
        { direction: "to_church" as const, leg: rider.to },
        { direction: "from_church" as const, leg: rider.from },
      ];
      for (const { direction, leg } of legs) {
        if (!leg) continue;
        const hasDriver = leg.driver !== undefined;
        await tx.insert(schema.rideLegs).values({
          requestId: request.id,
          serviceId: service.id,
          direction,
          status: leg.status,
          driverId: leg.driver === undefined ? null : drivers[leg.driver]?.id,
          tripNumber: hasDriver ? 1 : null,
          confirmedAt: leg.status === "confirmed" ? now : null,
          releasedAt: leg.released ? now : null,
          offeredAt: leg.status === "offered" ? now : null,
        });
      }
    }
  });
}

/** Runs only from the command line, not when a test imports this file. */
async function main() {
  const { isLocal } = assertSafeToSeed(process.env, process.argv.includes("--allow-remote"));
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const db = createDatabase(pool);
    // Seeding wipes the tables first, so never do it to a remote database that
    // already holds people.
    if (!isLocal && (await db.$count(schema.people)) > 0) {
      throw new Error("Refusing to seed: this remote database already has people in it.");
    }
    await seedDatabase(db, new Date());
    console.log(
      `Seeded ${DRIVERS.length} drivers and ${RIDERS.length} requests. All invented.`,
    );
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Seeding failed");
    process.exitCode = 1;
  });
}
