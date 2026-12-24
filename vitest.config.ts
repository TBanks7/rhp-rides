/** Two groups of tests: "unit" needs nothing running, "db" needs a local Postgres. */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The database tests read TEST_DATABASE_URL from here.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path("."),
      // "server-only" throws outside a Next.js server on purpose. Tests are a
      // safe place to use server code, so they get its empty version.
      "server-only": path("node_modules/server-only/empty.js"),
    },
  },
  test: {
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        extends: true,
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
