import { expect, test } from "vitest";
import { phoneFriendlyHost } from "@/lib/wifi";

test("links made on this computer also open on a phone", () => {
  expect(phoneFriendlyHost("localhost:3000", "192.168.0.5")).toBe("192.168.0.5:3000");
  expect(phoneFriendlyHost("127.0.0.1:3000", "192.168.0.5")).toBe("192.168.0.5:3000");
  expect(phoneFriendlyHost("localhost", "192.168.0.5")).toBe("192.168.0.5");
});

test("other addresses stay as they are, and so does everything without Wi-Fi", () => {
  expect(phoneFriendlyHost("192.168.0.9:3000", "192.168.0.5")).toBe("192.168.0.9:3000");
  expect(phoneFriendlyHost("localhost.example:3000", "192.168.0.5")).toBe(
    "localhost.example:3000",
  );
  expect(phoneFriendlyHost("localhost:3000", undefined)).toBe("localhost:3000");
});
