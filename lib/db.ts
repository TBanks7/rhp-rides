/**
 * The database connection.
 *
 * Uses the standard "pg" driver, which Neon recommends on Vercel. It supports
 * interactive transactions, which the seat rules depend on, and the same code
 * runs against the local database.
 */
import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "./env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

/** Wraps a connection pool. Scripts and tests pass their own. */
export function createDatabase(pool: Pool): Database {
  return drizzle({ client: pool, schema });
}

// Next.js reloads this file on every edit in development. Keeping the database
// on globalThis stops each reload from opening another set of connections.
const store = globalThis as typeof globalThis & { rhpDatabase?: Database };

/** The app's database. Connects on first use, so builds do not need one. */
export function getDb(): Database {
  if (!store.rhpDatabase) {
    const pool = new Pool({
      connectionString: getEnv().DATABASE_URL,
      max: 5,
      // Give up with an error rather than hang, but allow for Neon waking up.
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 5_000,
    });
    // Closes idle connections before Vercel pauses the function.
    attachDatabasePool(pool);
    store.rhpDatabase = createDatabase(pool);
  }
  return store.rhpDatabase;
}

/** True when the database refused a duplicate because of this unique rule. */
export function isUniqueViolation(error: unknown, rule: string): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === "23505" &&
    "constraint" in cause &&
    cause.constraint === rule
  );
}
