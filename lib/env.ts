/**
 * Reads and checks the environment variables.
 *
 * A missing key should stop the app at startup with a clear message, not
 * surface as a strange error on a Sunday morning. instrumentation.ts calls
 * getEnv() once when the server starts.
 */
import "server-only";
import { z } from "zod";

/** A setting that must be exactly 32 random bytes, written in base64. */
const base64Key = z
  .string()
  .refine(
    (value) => Buffer.from(value, "base64").length === 32,
    "must be 32 random bytes in base64",
  );

const envSchema = z
  .object({
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgresql:// address"),
    COORDINATOR_PASSWORD_HASH: z
      .string()
      .regex(/^scrypt:\d+:\d+:\d+:[\w-]+:[\w-]+$/, "must come from: npm run password"),
    COORDINATOR_WHATSAPP: z
      .string()
      .regex(/^[1-9]\d{9,14}$/, "must be digits only, with the country code"),
    DATA_ENCRYPTION_KEY: base64Key,
    PHONE_LOOKUP_KEY: base64Key,
    VAPID_PRIVATE_KEY: z.string().min(40, "must come from: npm run keys"),
    VAPID_CONTACT: z
      .string()
      .regex(/^mailto:\S+@\S+$/, "must look like mailto:name@example.org"),
    CRON_SECRET: z.string().min(32, "must be at least 32 characters"),
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().min(80, "must come from: npm run keys"),
    NEXT_PUBLIC_APP_NAME: z.string().min(1, "must not be empty"),
    NEXT_PUBLIC_APP_URL: z.url("must be a full web address"),
    /** A pretend time for browser tests. See lib/clock.ts. */
    TEST_NOW: z.iso.datetime("must look like 2026-12-24T17:00:00Z").optional(),
  })
  // Reusing one key for two jobs would let a weakness in one affect the other.
  .refine((env) => env.DATA_ENCRYPTION_KEY !== env.PHONE_LOOKUP_KEY, {
    path: ["PHONE_LOOKUP_KEY"],
    message: "must be different from DATA_ENCRYPTION_KEY",
  })
  // A pretend clock on real rides would open and close requests at the wrong time.
  .refine((env) => !env.TEST_NOW || /_test$/.test(new URL(env.DATABASE_URL).pathname), {
    path: ["TEST_NOW"],
    message: "only works with a database whose name ends in _test",
  });

export type Env = z.infer<typeof envSchema>;

/**
 * Checks a set of variables and returns them typed.
 * The error lists variable names and advice only, never the values, because
 * startup errors end up in logs.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join(".");
    return source[name] ? `  ${name} ${issue.message}` : `  ${name} is missing`;
  });
  throw new Error(
    `Some settings are missing or wrong:\n${problems.join("\n")}\nSee .env.example for what each one is.`,
  );
}

let cached: Env | undefined;

/** The checked settings. Read on first use, so builds do not need real secrets. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
