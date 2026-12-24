/**
 * Adds the Content Security Policy to every page, and keeps phones remembered.
 *
 * The policy tells the browser to run only scripts carrying this request's
 * random value (the nonce). If someone managed to inject a script into a page,
 * it would not have the nonce, so it would not run.
 *
 * This file is NOT where permissions are checked. Every data function and
 * Server Action checks for itself (SPEC.md 11.2).
 */
import { NextResponse, type NextRequest } from "next/server";
import { cookieSettings, PEOPLE_COOKIE, PERSON_SECONDS } from "./lib/cookies";

const isDevelopment = process.env.NODE_ENV === "development";

function contentSecurityPolicy(nonce: string): string {
  const rules = [
    "default-src 'self'",
    // React's development tools need eval. Production never does.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${isDevelopment ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${isDevelopment ? " ws:" : ""}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  // Only on Vercel, where there is HTTPS. On a local test server this would
  // make the browser ask for pages that are not there.
  if (process.env.VERCEL) rules.push("upgrade-insecure-requests");
  return rules.join("; ");
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const policy = contentSecurityPolicy(nonce);

  // Next.js reads the nonce from the request and adds it to its own scripts.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  // Pages hold personal data, so nothing between us and the phone may keep a copy.
  response.headers.set("Cache-Control", "private, no-store");

  // Each visit gives the phone another 180 days. Pages cannot set cookies
  // while they are being drawn, so it happens here. The database still decides
  // whether the token inside is valid. Only for full page visits: a background
  // load could finish late and undo someone switching person.
  const remembered = request.cookies.get(PEOPLE_COOKIE)?.value;
  // Not for /open either, which is about to put someone else first.
  const isSwitching = request.nextUrl.pathname === "/open";
  if (remembered && !isSwitching && request.headers.get("sec-fetch-dest") === "document") {
    response.cookies.set(PEOPLE_COOKIE, remembered, cookieSettings(PERSON_SECONDS));
  }
  return response;
}

export const config = {
  // Everything except built files and icons, which are the same for everyone.
  matcher: ["/((?!_next/static|_next/image|icon|apple-icon|badge).*)"],
};
