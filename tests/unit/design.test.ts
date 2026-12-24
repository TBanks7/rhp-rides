/** Checks the real colours in globals.css against WCAG 2.2 AA. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { seatsFreeText } from "@/components/seats";

const css = readFileSync("app/globals.css", "utf8");

function brightness(token: string): number {
  const hex = css.match(new RegExp(`--color-${token}: #([0-9a-f]{6});`))?.[1];
  if (!hex) throw new Error(`No colour called ${token}`);
  const [red, green, blue] = [0, 2, 4].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
  const [dark, light] = [brightness(first), brightness(second)].sort((a, b) => a - b) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

const TEXT = ["ink", "ink-soft", "success", "warning", "danger"];
const BACKGROUNDS = ["canvas", "surface"];

it.each(TEXT.flatMap((text) => BACKGROUNDS.map((background) => [text, background] as const)))(
  "%s text is readable on %s",
  (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  },
);

it("button text is readable, including while pressed or unavailable", () => {
  expect(contrast("surface", "primary")).toBeGreaterThanOrEqual(4.5);
  expect(contrast("surface", "primary-press")).toBeGreaterThanOrEqual(4.5);
  for (const text of ["ink", "ink-soft", "danger"]) {
    expect(contrast(text, "line")).toBeGreaterThanOrEqual(4.5);
  }
});

it("field borders and empty seats can be seen", () => {
  for (const background of BACKGROUNDS) {
    expect(contrast("line-strong", background)).toBeGreaterThanOrEqual(3);
  }
});

it("describes free seats in words", () => {
  expect([0, 1, 3].map(seatsFreeText)).toEqual(["Full", "1 seat free", "3 seats free"]);
});
