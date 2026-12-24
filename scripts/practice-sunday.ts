/**
 * Runs the app as if it were 9:10 on Sunday morning, to try "On my way",
 * "Picked up", "Dropped off" and "I'm ready" on any day of the week.
 *
 *   npm run dev:sunday
 *
 * It has its own practice database, filled with invented people again every
 * time it starts. The one that `npm run dev` uses is never touched.
 */
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { eq } from "drizzle-orm";
import { createToken, hashToken } from "../lib/crypto";
import { currentSunday, formatDay, torontoMoment } from "../lib/dates";
import { people } from "../lib/schema";
import { wifiAddresses } from "../lib/wifi";
import { rebuildDatabase } from "../tests/db/setup";
import { assertSafeToSeed, seedDatabase } from "./seed";

const PORT = process.env.PORT ?? "3000";

const isPortBusy = () =>
  new Promise<boolean>((resolve) => {
    const socket = connect(Number(PORT), "localhost");
    socket.once("error", () => resolve(false));
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
  });

async function main() {
  // Next.js runs only one development server per project.
  if (await isPortBusy()) {
    throw new Error("The app is already running. Stop it with Ctrl+C, then try again.");
  }
  // Refuses any database that is not on this computer.
  assertSafeToSeed(process.env, false);

  // lib/env.ts accepts a pretend time only with a database whose name ends in _test.
  const database = new URL(process.env.DATABASE_URL!);
  database.pathname = "/rhp_rides_practice_test";
  const { db, pool } = await rebuildDatabase(database.href);
  const now = new Date();
  await seedDatabase(db, now);

  // Two ready-made private links. They open nothing but the practice database.
  const links: Record<string, string> = {};
  for (const firstName of ["Ben", "Ada"]) {
    const token = createToken();
    await db
      .update(people)
      .set({ linkTokenHash: hashToken(token) })
      .where(eq(people.firstName, firstName));
    links[firstName] = `http://${wifiAddresses()[0] ?? "localhost"}:${PORT}/go#${token}`;
  }
  await pool.end();

  const sunday = currentSunday(now);
  console.log(`
Practice: ${formatDay(sunday)}, 9:10 AM. Everyone is invented.

  Ben, a driver:  ${links.Ben}
                  (last four digits: 0101)
  Ada, his rider: ${links.Ada}

Open Ben's link in a normal window and Ada's in a private one, or use a phone on
the same Wi-Fi. Two private windows would share one sign-in.
Press Ctrl+C to stop, then use "npm run dev" as usual.
`);

  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev"], {
    stdio: "inherit",
    env: {
      ...process.env,
      PORT,
      DATABASE_URL: database.href,
      TEST_NOW: torontoMoment(sunday, "09:10").toISOString(),
    },
  });
  // Ctrl+C reaches the app too. Wait for it to close by itself.
  process.on("SIGINT", () => {});
  server.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Practice did not start");
  process.exitCode = 1;
});
