/**
 * Runs a private Postgres for this project, without Docker.
 *
 *   npm run db:up      starts it, creating it the first time
 *   npm run db:down    stops it and keeps its data
 *
 * It uses the Postgres programs already on this computer, but keeps its own
 * data in .postgres/ and its own port (5433). Any other database on this
 * computer is left alone. It holds invented data only, and 127.0.0.1 keeps it
 * out of reach of other devices.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Pool } from "pg";

const DATA = resolve(".postgres");
const PORT = "5433";
const PROGRAMS = "C:/Program Files/PostgreSQL";

/** Finds a Postgres program: POSTGRES_BIN first, then the usual Windows place, then PATH. */
function program(name: string): string {
  if (process.env.POSTGRES_BIN) return join(process.env.POSTGRES_BIN, name);
  if (existsSync(PROGRAMS)) {
    const [newest] = readdirSync(PROGRAMS).sort((a, b) => Number(b) - Number(a));
    if (newest) return join(PROGRAMS, newest, "bin", `${name}.exe`);
  }
  return name;
}

/** Output is ignored because Windows would otherwise wait for the database to close it. */
function run(name: string, options: string[]): boolean {
  return spawnSync(program(name), options, { stdio: "ignore" }).status === 0;
}

const isRunning = () => run("pg_ctl", ["status", "-D", DATA]);

function createDataFolder() {
  const passwordFile = resolve(".postgres-password");
  writeFileSync(passwordFile, "rides");
  try {
    const made = run("initdb", [
      ...["-D", DATA, "-U", "rides", "-E", "UTF8", "--locale=C"],
      ...["-A", "scram-sha-256", `--pwfile=${passwordFile}`],
    ]);
    if (!made) throw new Error("Could not create the database. Is Postgres installed?");
  } finally {
    rmSync(passwordFile, { force: true });
  }
}

async function start() {
  if (!existsSync(join(DATA, "PG_VERSION"))) createDataFolder();
  if (!isRunning()) {
    const settings = `-p ${PORT} -c listen_addresses=127.0.0.1`;
    const log = join(DATA, "server.log");
    if (!run("pg_ctl", ["start", "-w", "-D", DATA, "-o", settings, "-l", log])) {
      throw new Error(`The database did not start. Look in ${log}, or check port ${PORT}.`);
    }
  }
  const pool = new Pool({
    connectionString: `postgresql://rides:rides@127.0.0.1:${PORT}/postgres`,
  });
  try {
    const found = await pool.query("select 1 from pg_database where datname = 'rhp_rides'");
    if (found.rowCount === 0) await pool.query("create database rhp_rides");
  } finally {
    await pool.end();
  }
  console.log(`The database is running on port ${PORT}.`);
}

function stop() {
  if (isRunning() && !run("pg_ctl", ["stop", "-w", "-m", "fast", "-D", DATA])) {
    throw new Error("The database did not stop.");
  }
  console.log("The database is stopped. Its data is kept.");
}

try {
  if (process.argv[2] === "down") stop();
  else await start();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Something went wrong");
  process.exitCode = 1;
}
