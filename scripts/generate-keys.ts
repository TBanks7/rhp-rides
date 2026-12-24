/**
 * Creates .env.local with fresh random keys and values for the local database.
 *
 *   npm run keys
 *
 * It only fills in blanks. A key that already exists is never replaced,
 * because losing one makes saved phones and addresses unreadable. The values
 * are written to the file and never shown on screen.
 *
 * It cannot check the settings first like the app does, since its job is to
 * create them.
 */
import { createECDH, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hashPassword } from "../lib/crypto";

/** scripts/test-site.ts passes its own file, for an online test site. */
const FILE = process.argv[2] ?? ".env.local";
const isLocal = FILE === ".env.local";

/** A VAPID key pair: the standard P-256 keys that Web Push uses for signing. */
function createVapidKeys() {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  // Rarely, the private number starts with zeros and comes out short.
  const privateKey = Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32);
  return {
    publicKey: pair.getPublicKey().toString("base64url"),
    privateKey: privateKey.toString("base64url"),
  };
}

const vapid = createVapidKeys();
const values: Record<string, string> = {
  ...(isLocal && {
    DATABASE_URL: "postgresql://rides:rides@localhost:5433/rhp_rides",
    TEST_DATABASE_URL: "postgresql://rides:rides@localhost:5433/rhp_rides_test",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  }),
  // A password nobody knows, so the app can start. Run `npm run password` to
  // choose a real one.
  COORDINATOR_PASSWORD_HASH: await hashPassword(randomBytes(32).toString("base64url")),
  COORDINATOR_WHATSAPP: "17055550100",
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  PHONE_LOOKUP_KEY: randomBytes(32).toString("base64"),
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_CONTACT: "mailto:coordinator@example.org",
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: vapid.publicKey,
  CRON_SECRET: randomBytes(32).toString("base64url"),
};

const current = readFileSync(existsSync(FILE) ? FILE : ".env.example", "utf8");

// The VAPID keys only work as a pair, so never fill in just one of them.
if (
  /^VAPID_PRIVATE_KEY=\S/m.test(current) !== /^NEXT_PUBLIC_VAPID_PUBLIC_KEY=\S/m.test(current)
) {
  console.error("Only one of the two VAPID keys is set. Restore the other, or clear both.");
  process.exit(1);
}

const filled: string[] = [];
const updated = current.replace(/^([A-Z_]+)=[ \t]*$/gm, (line, name: string) => {
  const value = values[name];
  if (!value) return line;
  filled.push(name);
  return `${name}=${value}`;
});

writeFileSync(FILE, updated, { mode: 0o600 });
console.log(
  filled.length ? `Added to ${FILE}: ${filled.join(", ")}` : `${FILE} already has every value.`,
);
