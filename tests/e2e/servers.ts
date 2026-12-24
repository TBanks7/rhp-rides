/** The three copies of the app that browser tests use, each stuck near its own moment. */
export const SERVERS = {
  /** Noon on Thursday, long before the cutoff. */
  thursday: { port: 3100, now: "2026-12-24T17:00:00Z" },
  /** 9 PM on Saturday, an hour after it. */
  saturday: { port: 3101, now: "2026-12-27T02:00:00Z" },
  /** 9:10 AM on the Sunday, while drivers are out. */
  sunday: { port: 3102, now: "2026-12-27T14:10:00Z" },
};
export type ServerName = keyof typeof SERVERS;

export const addressOf = (name: ServerName) => `http://localhost:${SERVERS[name].port}`;

/**
 * Invented people whose phones are already signed in. Regular and Steady rode
 * last Sunday and have not asked yet. The tokens open only the test databases.
 */
export const SIGNED_IN = [
  "Ada",
  "Mercy",
  "Regular",
  "Steady",
  // Drivers, on phones that have opened their private link.
  "Ben",
  "Samuel",
  "Grace",
  "Esther",
  "Tunde",
] as const;
/** A coordinator device that is already signed in. */
export const COORDINATOR_TOKEN = "browser-test-token-for-coordinator";

export const testToken = (firstName: (typeof SIGNED_IN)[number]) =>
  `browser-test-token-for-${firstName}`;
