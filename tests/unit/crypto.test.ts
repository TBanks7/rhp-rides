import { beforeAll, describe, expect, it } from "vitest";
import {
  createToken,
  decryptText,
  encryptText,
  hashPassword,
  hashToken,
  phoneLookup,
  verifyPassword,
} from "@/lib/crypto";
import { TEST_ENV } from "../test-env";

beforeAll(() => {
  Object.assign(process.env, TEST_ENV);
});

const PHONE = "+17055550111";

describe("encryption", () => {
  it("gives back exactly what was encrypted, including accents", () => {
    const address = "12 Example Street, Ọ̀ṣun Suite é";
    expect(decryptText(encryptText(address, "person.address"), "person.address")).toBe(address);
  });

  it("does not contain the original text", () => {
    const stored = encryptText(PHONE, "person.phone");
    expect(stored).not.toContain("5550111");
    expect(Buffer.from(stored.split(".")[3]!, "base64url").toString()).not.toContain("5550111");
  });

  it("looks different every time, so equal values cannot be spotted", () => {
    expect(encryptText(PHONE, "person.phone")).not.toBe(encryptText(PHONE, "person.phone"));
  });

  it("records the key version", () => {
    expect(encryptText(PHONE, "person.phone").startsWith("1.")).toBe(true);
  });

  it.each([
    ["the IV", 1],
    ["the tag", 2],
    ["the data", 3],
  ])("refuses a value when %s was altered", (_part, position) => {
    const parts = encryptText(PHONE, "person.phone").split(".");
    const bytes = Buffer.from(parts[position]!, "base64url");
    bytes[0] = bytes[0]! ^ 1;
    parts[position] = bytes.toString("base64url");
    expect(() => decryptText(parts.join("."), "person.phone")).toThrow();
  });

  it("refuses a shortened tag", () => {
    const parts = encryptText(PHONE, "person.phone").split(".");
    parts[2] = Buffer.from(parts[2]!, "base64url").subarray(0, 4).toString("base64url");
    expect(() => decryptText(parts.join("."), "person.phone")).toThrow();
  });

  it("refuses a value moved from another column", () => {
    expect(() =>
      decryptText(encryptText("A note", "request.note"), "person.address"),
    ).toThrow();
  });

  it("refuses text that is not encrypted, or uses an unknown key", () => {
    expect(() => decryptText(PHONE, "person.phone")).toThrow("expected format");
    expect(() => decryptText("9.a.b.c", "person.phone")).toThrow("Unknown encryption key");
  });
});

describe("phone lookup and tokens", () => {
  it("matches the same phone and separates different ones", () => {
    expect(phoneLookup(PHONE)).toBe(phoneLookup(PHONE));
    expect(phoneLookup(PHONE)).not.toBe(phoneLookup("+17055550112"));
  });

  it("creates long tokens that never repeat", () => {
    const tokens = new Set(Array.from({ length: 100 }, createToken));
    expect(tokens.size).toBe(100);
    for (const token of tokens) expect(Buffer.from(token, "base64url")).toHaveLength(32);
  });

  it("hashes tokens repeatably without revealing them", () => {
    const token = createToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toContain(token);
  });
});

describe("coordinator password", () => {
  it("accepts the right password and rejects others", async () => {
    const hash = await hashPassword("invented test password");
    expect(hash).not.toContain("$");
    expect(hash).not.toContain("invented");
    expect(await verifyPassword("invented test password", hash)).toBe(true);
    expect(await verifyPassword("invented test passwore", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("rejects a damaged hash instead of crashing", async () => {
    expect(await verifyPassword("anything", "not-a-hash")).toBe(false);
  });
});
