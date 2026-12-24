/**
 * Draws the app's icons from the seat in components/seats.tsx. Run it again only
 * if the seat or the colours change: npx tsx scripts/make-icons.ts
 *
 * Phones cut icons into circles and rounded squares, so the seat stays well
 * inside and the background fills every corner.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const css = readFileSync("app/globals.css", "utf8");
const colour = (name: string) => {
  const found = css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1];
  if (!found) throw new Error(`No colour called ${name}`);
  return found;
};

const seats = readFileSync("components/seats.tsx", "utf8");
const shapes = seats.match(/<rect[^>]+\/>\s*<path[^>]+\/>/)?.[0];
if (!shapes) throw new Error("The seat was not found in components/seats.tsx");

/** A square with the seat in the middle, taking up `share` of its height. */
function draw(share: number, seat: string, background?: string) {
  const size = 28 / share;
  const [x, y] = [(size - 26) / 2, (size - 28) / 2];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-x} ${-y} ${size} ${size}">
${background ? `<rect x="${-x}" y="${-y}" width="${size}" height="${size}" fill="${background}"/>\n` : ""}<g fill="${seat}" stroke="${seat}" stroke-width="1.5" stroke-linejoin="round">${shapes}</g>
</svg>
`;
}

const icon = draw(0.5, colour("canvas"), colour("ink"));
// Android shows only the outline of a badge, in its own colour.
const badge = draw(0.85, "#ffffff");

writeFileSync("app/icon.svg", icon);
const browser = await chromium.launch();
for (const { path, size, svg } of [
  { path: "app/apple-icon.png", size: 180, svg: icon },
  { path: "public/icon-192.png", size: 192, svg: icon },
  { path: "public/icon-512.png", size: 512, svg: icon },
  { path: "public/badge.png", size: 96, svg: badge },
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.screenshot({ path, omitBackground: true });
  await page.close();
}
await browser.close();
