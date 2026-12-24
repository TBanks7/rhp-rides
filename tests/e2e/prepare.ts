/** Builds and fills the browser tests' databases. Runs before the servers start. */
import { eq } from "drizzle-orm";
import { encryptText, hashToken, phoneLookup } from "@/lib/crypto";
import { cutoffMoment } from "@/lib/dates";
import type { Database } from "@/lib/db";
import { landmarks, people, rideLegs, rideRequests, services, sessions } from "@/lib/schema";
import { seedDatabase } from "@/scripts/seed";
import { createTestDatabase } from "../db/setup";
import { TEST_ENV } from "../test-env";
import { COORDINATOR_TOKEN, SERVERS, SIGNED_IN, testToken } from "./servers";

// All start from the same Thursday, so Saturday's requests were made in time.
const now = new Date(SERVERS.thursday.now);

/** Two invented people who rode last Sunday and have not asked for this one. */
async function addRegulars(db: Database) {
  const [landmark] = await db
    .select()
    .from(landmarks)
    .where(eq(landmarks.name, "Trent University"));
  const [lastSunday] = await db
    .insert(services)
    .values({
      serviceDate: "2026-12-20",
      serviceTime: "10:00",
      pickupStart: "09:00",
      pickupEnd: "10:00",
      cutoffAt: cutoffMoment("2026-12-20", "20:00"),
    })
    .returning();
  for (const [index, firstName] of ["Regular", "Steady"].entries()) {
    const phone = `+1705555018${index}`;
    const [person] = await db
      .insert(people)
      .values({
        firstName,
        lastName: "Invented",
        phoneEncrypted: encryptText(phone, "person.phone"),
        phoneLookup: phoneLookup(phone),
        addressEncrypted: encryptText("12 Example Street", "person.address"),
        landmarkId: landmark!.id,
        usualHeadcount: 2,
        usualDirection: "both",
        consentedAt: now,
      })
      .returning();
    const [request] = await db
      .insert(rideRequests)
      .values({
        serviceId: lastSunday!.id,
        personId: person!.id,
        headcount: 2,
        readyFrom: "09:15",
        addressEncrypted: encryptText("12 Example Street", "request.address"),
        landmarkId: landmark!.id,
        adultTravelling: true,
      })
      .returning();
    await db.insert(rideLegs).values([
      {
        requestId: request!.id,
        serviceId: lastSunday!.id,
        direction: "to_church",
        status: "open",
      },
      {
        requestId: request!.id,
        serviceId: lastSunday!.id,
        direction: "from_church",
        status: "open",
      },
    ]);
  }
}

for (const name of Object.keys(SERVERS)) {
  const { db, pool } = await createTestDatabase(name);
  await seedDatabase(db, now);
  await addRegulars(db);
  for (const firstName of SIGNED_IN) {
    const [person] = await db.select().from(people).where(eq(people.firstName, firstName));
    if (!person) throw new Error(`There is no ${firstName}`);
    await db.insert(sessions).values({
      tokenHash: hashToken(testToken(firstName)),
      role: "person",
      personId: person.id,
      phoneConfirmed: person.driverStatus === "approved",
      expiresAt: new Date(now.getTime() + 30 * 86_400_000),
      lastUsedAt: now,
    });
  }
  await db.insert(sessions).values({
    tokenHash: hashToken(COORDINATOR_TOKEN),
    role: "coordinator",
    passwordFingerprint: hashToken(TEST_ENV.COORDINATOR_PASSWORD_HASH),
    expiresAt: new Date(now.getTime() + 30 * 86_400_000),
    lastUsedAt: now,
  });
  await pool.end();
}
