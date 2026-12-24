/** Settings for Drizzle Kit, which turns lib/schema.ts into SQL migrations. */
import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// Drizzle Kit runs outside Next.js, so it has to load the local settings itself.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    // Neon recommends its direct address for migrations and its pooled one for
    // the app. Locally there is only one address, so it covers both.
    url: process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL || "",
  },
  strict: true,
  verbose: true,
});
