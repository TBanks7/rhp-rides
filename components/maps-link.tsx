"use client";

/**
 * Opens an address in the phone's own maps app. Nothing leaves the app until
 * the driver taps it. Computers have no maps app to open, so they get no
 * button rather than a map website nobody agreed to.
 */
import { useSyncExternalStore } from "react";
import { buttonClasses } from "./button-styles";

const never = () => () => {};

function mapsAddress(address: string): string | null {
  // Most people leave the city out.
  const place = encodeURIComponent(
    address.includes(",") ? address : `${address}, Peterborough, Ontario`,
  );
  if (/Android/i.test(navigator.userAgent)) return `geo:0,0?q=${place}`;
  const isApple =
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    // Newer iPads say they are a Mac, but a Mac has no touch screen.
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return isApple ? `https://maps.apple.com/?q=${place}` : null;
}

export function MapsLink({ address }: { address: string }) {
  const href = useSyncExternalStore(
    never,
    () => mapsAddress(address),
    () => null,
  );
  if (!href) return null;
  return (
    <a href={href} rel="noreferrer" className={buttonClasses("second")}>
      Open in maps
    </a>
  );
}
