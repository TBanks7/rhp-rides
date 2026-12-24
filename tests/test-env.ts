/** Opens nothing but the test databases. */
export const TEST_PASSWORD = "invented password for tests";

/** Fixed, worthless settings for tests, so they never depend on real keys. */
export const TEST_ENV = {
  DATABASE_URL: "postgresql://rides:rides@localhost:5433/rhp_rides_test",
  // A cheap hash of TEST_PASSWORD, so tests are not slowed down.
  COORDINATOR_PASSWORD_HASH:
    "scrypt:1024:8:1:cmhwLXJpZGVzLXRlc3RzIQ:WpsfmfA2hBhs4CkIV7Qgo9YU_M2w0P5YGhm-_8FK_2w",
  COORDINATOR_WHATSAPP: "17055550100",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  PHONE_LOOKUP_KEY: Buffer.alloc(32, 2).toString("base64"),
  // A real pair, because the library checks them. Made for tests and used nowhere else.
  VAPID_PRIVATE_KEY: "cSfDHHgd4nheZ2IWvrPlC_e0ZbCSVCAQk8d3cT9M2xw",
  VAPID_CONTACT: "mailto:test@example.org",
  CRON_SECRET: "x".repeat(43),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY:
    "BK5EEcxbS2vjnVsnJ-vuKDoyf20A1MqN3BXEJs3npf_m64QaE5PxSc6lBjbqQ98C92QV_vv35A6JwgYG65qXgJs",
  NEXT_PUBLIC_APP_NAME: "RHP Rides",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
};

/**
 * Each group of tests has its own database, such as "requests", so they can
 * run at the same time without disturbing each other.
 */
export function testDatabaseUrl(purpose: string): string {
  const url = new URL(process.env.TEST_DATABASE_URL || TEST_ENV.DATABASE_URL);
  // Test databases are deleted and rebuilt, so be certain it is the right one.
  if (!/^\/\w+_test$/.test(url.pathname)) {
    throw new Error('The test database name must end in "_test"');
  }
  url.pathname = url.pathname.replace(/_test$/, `_${purpose}_test`);
  return url.href;
}
