/**
 * Browser tests at phone size, against the production build, because the real
 * Content Security Policy only applies there. Run `npm run build` first.
 */
import { defineConfig, devices } from "@playwright/test";
import { addressOf, SERVERS, type ServerName } from "./tests/e2e/servers";
import { TEST_ENV, testDatabaseUrl } from "./tests/test-env";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    viewport: { width: 375, height: 812 },
    baseURL: addressOf("thursday"),
  },
  webServer: (Object.keys(SERVERS) as ServerName[]).map((name) => ({
    // Started directly, not through npm, so that Windows stops it properly afterwards.
    command: `node node_modules/next/dist/bin/next start --port ${SERVERS[name].port}`,
    url: addressOf(name),
    reuseExistingServer: false,
    env: {
      ...TEST_ENV,
      DATABASE_URL: testDatabaseUrl(name),
      TEST_NOW: SERVERS[name].now,
    },
  })),
});
