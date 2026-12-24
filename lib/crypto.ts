/**
 * Encryption, hashing and random tokens, using only Node's built-in crypto.
 *
 * - Encrypt: things we must read again (phones, addresses, notes).
 * - Hash: things we only ever compare (link tokens, session tokens, password).
 * - Keyed hash (HMAC): finding a matching phone without decrypting every row.
 */
import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { getEnv } from "./env";

/**
 * Which column a value belongs to. It is mixed into the encryption, so a value
 * copied from one column into another fails to decrypt instead of being shown.
 */
export type EncryptedField =
  | "person.phone"
  | "person.address"
  | "request.address"
  | "request.note"
  | "push.endpoint"
  | "push.keys";

const CURRENT_KEY_VERSION = "1";

/**
 * Finds the key for a stored value. Every value records the key version that
 * made it. To rotate: add version 2 here with a new variable, make it current,
 * re-encrypt the old rows, then remove version 1.
 */
function encryptionKey(version: string): Buffer {
  if (version === "1") return Buffer.from(getEnv().DATA_ENCRYPTION_KEY, "base64");
  throw new Error("Unknown encryption key version");
}

/** Encrypts text with AES-256-GCM. Stored as "version.iv.tag.data". */
export function encryptText(plainText: string, field: EncryptedField): string {
  // GCM is only safe if the same key never sees the same IV twice, so each
  // value gets its own random one.
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(CURRENT_KEY_VERSION), iv);
  cipher.setAAD(Buffer.from(field));
  const data = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  return [
    CURRENT_KEY_VERSION,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    data.toString("base64url"),
  ].join(".");
}

/** Reverses encryptText. Throws if the value was altered or belongs to another field. */
export function decryptText(stored: string, field: EncryptedField): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version === undefined || iv === undefined || tag === undefined || data === undefined) {
    throw new Error("Encrypted value is not in the expected format");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(version),
    Buffer.from(iv, "base64url"),
    // Without this, Node would accept a shortened tag, which is easier to forge.
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(field));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * A repeatable fingerprint of a phone number in international format.
 * A plain hash would be easy to reverse, because there are few enough phone
 * numbers to try them all. The separate secret key prevents that.
 */
export function phoneLookup(normalisedPhone: string): string {
  const key = Buffer.from(getEnv().PHONE_LOOKUP_KEY, "base64");
  return createHmac("sha256", key).update(normalisedPhone).digest("base64url");
}

/**
 * A fingerprint for counting attempts, so that no raw IP address is stored.
 * Keyed for the same reason as phones: there are few enough addresses to guess.
 */
export function attemptKey(kind: string, source: string): string {
  const key = Buffer.from(getEnv().PHONE_LOOKUP_KEY, "base64");
  return createHmac("sha256", key).update(`attempt:${kind}:${source}`).digest("base64url");
}

/** A new unguessable token for a private link or a session. */
export function createToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * One-way hash for tokens. Fast SHA-256 is right here because the tokens are
 * already 32 random bytes. Passwords need the slow hash below.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/** scrypt cost settings, following OWASP's recommendation (about 128 MB per try). */
const SCRYPT = { N: 2 ** 17, r: 8, p: 1 } as const;

function runScrypt(
  password: string,
  salt: Buffer,
  length: number,
  N: number,
  r: number,
  p: number,
) {
  return new Promise<Buffer>((resolve, reject) => {
    // Normalising means an accented letter matches however the phone typed it.
    scrypt(
      password.normalize("NFKC"),
      salt,
      length,
      { N, r, p, maxmem: 256 * N * r },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

/**
 * Hashes the coordinator password as "scrypt:N:r:p:salt:hash".
 * The usual "$" separator is avoided because Next.js treats "$" in .env files
 * as the start of a variable name and would silently damage the hash.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await runScrypt(password, salt, 32, SCRYPT.N, SCRYPT.r, SCRYPT.p);
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join(":");
}

/** Checks a typed password against a stored hash, in constant time. */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [scheme, N, r, p, salt, hash] = storedHash.split(":");
  if (scheme !== "scrypt" || !N || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await runScrypt(
    password,
    Buffer.from(salt, "base64url"),
    expected.length,
    Number(N),
    Number(r),
    Number(p),
  );
  // A normal comparison stops at the first wrong byte, which leaks timing.
  return timingSafeEqual(actual, expected);
}
