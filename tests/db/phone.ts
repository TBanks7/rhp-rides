/** Stands in for a phone's cookies and the clock, so tests can be different people at different times. */
import { vi } from "vitest";

type Cookie = { value: string };
let jar = new Map<string, Cookie>();
export const clock = { now: new Date("2026-12-24T17:00:00Z") };

/** Thursday noon, long before the cutoff. */
export const THURSDAY = new Date("2026-12-24T17:00:00Z");
/** Saturday 9 PM, an hour after it. */
export const SATURDAY_NIGHT = new Date("2026-12-27T02:00:00Z");

export const nextHeaders = {
  cookies: vi.fn(async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: { maxAge?: number }) => {
      if (options.maxAge === 0) jar.delete(name);
      else jar.set(name, { value });
    },
  })),
  headers: vi.fn(async () => new Headers()),
};

export type Phone = Map<string, Cookie>;
export const newPhone = (): Phone => new Map();
/** Everything after this happens on this phone. */
export function pickUp(phone: Phone) {
  jar = phone;
}
