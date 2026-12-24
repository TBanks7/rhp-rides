import { describe, expect, it } from "vitest";
import { passwordDelay, shortAddress } from "@/lib/rate-limit";

it("makes each wrong password wait longer, up to five minutes", () => {
  expect([0, 4, 5, 6, 7, 8, 9, 500].map(passwordDelay)).toEqual([
    0, 0, 10, 30, 60, 120, 300, 300,
  ]);
});

describe("addresses", () => {
  it("keeps ordinary ones", () => expect(shortAddress("203.0.113.7")).toBe("203.0.113.7"));
  it("treats one home's IPv6 addresses as the same place", () => {
    expect(shortAddress("2001:DB8:1:2:aaaa::1")).toBe("2001:db8:1:2");
    expect(shortAddress("2001:db8:1:2:bbbb:c:d:e")).toBe("2001:db8:1:2");
    expect(shortAddress("2001:db8::1")).toBe("2001:db8");
  });
});
