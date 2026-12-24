/**
 * Next.js settings.
 *
 * The headers here never change between requests. The Content Security Policy
 * does change (it carries a fresh random value each time), so it lives in
 * proxy.ts instead.
 */
import type { NextConfig } from "next";
import { wifiAddresses } from "./lib/wifi";

const securityHeaders = [
  // Private links and codes must never leak to another site through the referrer.
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Older browsers' version of the CSP "frame-ancestors" rule.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Keeps the whole site out of search results.
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  // For trying the app on a phone: this computer's own addresses on the Wi-Fi, which
  // the development server would otherwise refuse. Has no effect on the live site.
  allowedDevOrigins: wifiAddresses(),
  poweredByHeader: false,
  // Without this, `npm run dev` prints every form's contents in the terminal.
  logging: { serverFunctions: false },
  // Stops the dev server from adding feedback instructions for AI tools.
  experimental: { agentFeedback: false, agentUpgrade: false },
  // Cache Components stays off on purpose. It pre-builds page shells, which
  // cannot carry the per-request value our Content Security Policy needs.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
