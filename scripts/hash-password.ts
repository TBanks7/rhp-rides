/**
 * Sets the coordinator password on this computer.
 *
 *   npm run password
 *
 * The password is hidden while typing. Only a one-way hash of it is saved, in
 * .env.local. The hash is also printed, for the Vercel project settings.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { hashPassword } from "../lib/crypto";

/** scripts/test-site.ts passes its own file, for an online test site. */
const FILE = process.argv[2] ?? ".env.local";
const MINIMUM_LENGTH = 8;

if (!existsSync(FILE)) {
  console.error(`There is no ${FILE} yet. Run this first: npm run keys`);
  process.exit(1);
}

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const terminal = createInterface({ input: process.stdin, output, terminal: true });

async function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  hidden = true;
  const answer = await terminal.question("");
  hidden = false;
  process.stdout.write("\n");
  return answer;
}

const password = await askHidden(
  `New coordinator password (at least ${MINIMUM_LENGTH} characters): `,
);
if (password.length < MINIMUM_LENGTH) {
  console.error(`That is too short. Use at least ${MINIMUM_LENGTH} characters.`);
  process.exit(1);
}
if ((await askHidden("Type it again: ")) !== password) {
  console.error("Those did not match. Nothing was changed.");
  process.exit(1);
}
terminal.close();

const setting = `COORDINATOR_PASSWORD_HASH=${await hashPassword(password)}`;
// Every older line goes, so that two of them can never disagree.
const others = readFileSync(FILE, "utf8")
  .split(/\r?\n/)
  .filter((line) => !line.startsWith("COORDINATOR_PASSWORD_HASH="));
writeFileSync(FILE, `${others.join("\n").trimEnd()}\n${setting}\n`, { mode: 0o600 });

console.log(`\nSaved in ${FILE}.`);
if (FILE === ".env.local") {
  console.log("Restart the app, then sign in at /board.");
  console.log(`\nFor the live site, add this to the Vercel project settings:\n${setting}`);
}
