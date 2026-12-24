/**
 * What time it is, for every rule that depends on the time.
 *
 * Browser tests need a pretend Thursday and a pretend Saturday night, so they
 * set TEST_NOW. lib/env.ts refuses to start the app with it unless the
 * database is a test one, so it can never affect real rides.
 */
import "server-only";
import { getEnv } from "./env";

const startedAt = Date.now();

export function currentTime(): Date {
  const pretend = getEnv().TEST_NOW;
  // A pretend clock still ticks, because sign-in delays need time to pass.
  return pretend ? new Date(Date.parse(pretend) + Date.now() - startedAt) : new Date();
}
