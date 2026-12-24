/** Gives the database tests a brand new, empty database, built by the real migrations. */
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { createDatabase, getDb } from "@/lib/db";
import { TEST_ENV, testDatabaseUrl } from "../test-env";

export async function createTestDatabase(purpose: string) {
  const url = testDatabaseUrl(purpose);
  // Test keys, not the developer's own.
  Object.assign(process.env, TEST_ENV, { DATABASE_URL: url });
  return rebuildDatabase(url);
}

/** Deletes a test database if it is there, and makes it again, empty. */
export async function rebuildDatabase(address: string) {
  const url = new URL(address);
  const name = url.pathname.slice(1);
  if (!/^\w+_test$/.test(name)) throw new Error('The database name must end in "_test"');

  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const admin = new Pool({ connectionString: adminUrl.href, max: 1 });
  try {
    await admin.query(`drop database if exists ${name} with (force)`);
    await admin.query(`create database ${name}`);
  } finally {
    await admin.end();
  }

  const pool = new Pool({ connectionString: url.href });
  const db = createDatabase(pool);
  await migrate(db, { migrationsFolder: "drizzle" });
  return { db, pool };
}

/** Closes the connections the app's own code opened, so the test run can finish. */
export async function closeAppDatabase() {
  const { $client } = getDb() as unknown as { $client: Pool };
  await $client.end();
}
