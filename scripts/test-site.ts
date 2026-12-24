/**
 * Prepares the online test site, which only ever holds invented people.
 *
 *   npm run testsite keys       Makes .env.test-site.local with its own fresh keys
 *   npm run testsite password   Sets the coordinator password for it
 *   npm run testsite database   Creates the tables and adds an invented Sunday
 *   npm run testsite migrate    Updates the tables and keeps the data
 *   npm run testsite settings   Makes .env.vercel-import.local, to import into Vercel
 *
 * Neither file is ever committed, and their values are never shown.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "../lib/env";

const FILE = ".env.test-site.local";
const IMPORT_FILE = ".env.vercel-import.local";

/** Runs one of this project's own tools and stops if it fails. */
function run(args: string[], env: Record<string, string | undefined> = process.env) {
  const { status } = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env: env as NodeJS.ProcessEnv,
  });
  if (status !== 0) process.exit(status ?? 1);
}
const script = (name: string, ...rest: string[]) => [
  "node_modules/tsx/dist/cli.mjs",
  "--conditions=react-server",
  `scripts/${name}.ts`,
  ...rest,
];

/** Every setting in the file that has a value. */
function readSettings() {
  if (!existsSync(FILE)) throw new Error("Run this first: npm run testsite keys");
  const settings: Record<string, string> = {};
  for (const line of readFileSync(FILE, "utf8").split(/\r?\n/)) {
    const [, name, value] = line.match(/^([A-Z_]+)=(.*)$/) ?? [];
    if (name && value) settings[name] = value.trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return settings;
}

/** The settings for the online database. Stops before a local one is used by mistake. */
function databaseSettings() {
  const settings = readSettings();
  const { DATABASE_URL } = settings;
  if (!DATABASE_URL) throw new Error(`Paste the Neon address after DATABASE_URL= in ${FILE}`);
  if (!/^postgres(ql)?:\/\/[^@]+@[^/]+\.neon\.tech\/./.test(DATABASE_URL)) {
    throw new Error(
      "DATABASE_URL is not a Neon address. Copy all of it, from postgresql:// on.",
    );
  }
  // Neon's direct address is the pooled one without "-pooler". Migrations need it.
  settings.DATABASE_URL_DIRECT = DATABASE_URL.replace("-pooler.", ".");
  parseEnv(settings);
  return settings;
}

/** Leaves out the database, because Vercel adds that itself when Neon is connected. */
function writeImportFile() {
  const lines = Object.entries(readSettings())
    .filter(([name]) => !name.includes("DATABASE_URL"))
    .map(([name, value]) => `${name}="${value}"\n`);
  writeFileSync(IMPORT_FILE, lines.join(""), { mode: 0o600 });
  console.log(`Saved ${lines.length} settings in ${IMPORT_FILE}. Import it into Vercel.`);
}

const migrate = () => {
  run(["node_modules/drizzle-kit/bin.cjs", "migrate"], {
    ...process.env,
    ...databaseSettings(),
  });
};

const steps: Record<string, () => void> = {
  keys: () => run(script("generate-keys", FILE)),
  password: () => run(script("hash-password", FILE)),
  migrate,
  database: () => {
    migrate();
    // Refuses if the database already has people in it.
    run(script("seed", "--allow-remote"), { ...process.env, ...databaseSettings() });
  },
  settings: writeImportFile,
};

const step = steps[process.argv[2] ?? ""];
try {
  if (!step) throw new Error(`Choose one of: ${Object.keys(steps).join(", ")}`);
  step();
} catch (error) {
  console.error(error instanceof Error ? error.message : "That did not work");
  process.exitCode = 1;
}
