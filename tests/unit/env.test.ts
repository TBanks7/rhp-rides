import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseEnv } from "@/lib/env";
import { assertSafeToSeed } from "@/scripts/seed";
import { TEST_ENV } from "../test-env";

it("accepts complete settings", () => {
  expect(parseEnv(TEST_ENV).NEXT_PUBLIC_APP_NAME).toBe("RHP Rides");
});

it("names every missing setting at once", () => {
  expect(() => parseEnv({})).toThrow(/DATABASE_URL is missing[\s\S]*CRON_SECRET is missing/);
});

it("never repeats a wrong value, because startup errors end up in logs", () => {
  const wrong = { ...TEST_ENV, DATA_ENCRYPTION_KEY: "short-secret-value" };
  expect(() => parseEnv(wrong)).toThrow("DATA_ENCRYPTION_KEY must be 32 random bytes");
  try {
    parseEnv(wrong);
  } catch (error) {
    expect(String(error)).not.toContain("short-secret-value");
  }
});

it("refuses one key used for two jobs", () => {
  expect(() =>
    parseEnv({ ...TEST_ENV, PHONE_LOOKUP_KEY: TEST_ENV.DATA_ENCRYPTION_KEY }),
  ).toThrow("must be different");
});

it("lists every setting in .env.example, with no real values", () => {
  const example = readFileSync(".env.example", "utf8");
  for (const name of Object.keys(TEST_ENV))
    expect(example).toMatch(new RegExp(`^${name}=`, "m"));
  expect(example.match(/^[A-Z_]+=.+$/gm)).toEqual(['NEXT_PUBLIC_APP_NAME="RHP Rides"']);
});

it("never seeds production, and is careful with remote databases", () => {
  const remote = { DATABASE_URL: "postgresql://a:b@db.example.org/x" };
  expect(() => assertSafeToSeed({ ...TEST_ENV, NODE_ENV: "production" }, true)).toThrow();
  expect(() => assertSafeToSeed({ ...TEST_ENV, VERCEL_ENV: "production" }, true)).toThrow();
  expect(() => assertSafeToSeed(remote, false)).toThrow("not on this computer");
  expect(assertSafeToSeed(remote, true)).toEqual({ isLocal: false });
  expect(assertSafeToSeed(TEST_ENV, false)).toEqual({ isLocal: true });
});

it("accepts a pretend time only with a test database", () => {
  const TEST_NOW = "2026-12-24T17:00:00Z";
  expect(parseEnv({ ...TEST_ENV, TEST_NOW }).TEST_NOW).toBe(TEST_NOW);
  expect(() =>
    parseEnv({ ...TEST_ENV, TEST_NOW, DATABASE_URL: "postgresql://a:b@db.example/rides" }),
  ).toThrow("TEST_NOW only works with a database whose name ends in _test");
});
