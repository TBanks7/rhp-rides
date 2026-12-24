/**
 * The scheduled job. vercel.json runs it at 7 AM and 6 PM, Toronto time.
 *
 * It works out from the clock what is due, so it does no harm to run it late,
 * twice, or at another time.
 */
import { timingSafeEqual } from "node:crypto";
import { hashToken } from "@/lib/crypto";
import { getEnv } from "@/lib/env";
import { runDailyJob } from "@/lib/news";

/** Seconds. Leaves time for a slow push service. */
export const maxDuration = 60;

export async function GET(request: Request) {
  // Vercel sends this secret. Hashing first makes both the same length, which
  // the constant-time comparison needs.
  const sent = Buffer.from(hashToken(request.headers.get("authorization") ?? ""));
  const expected = Buffer.from(hashToken(`Bearer ${getEnv().CRON_SECRET}`));
  if (!timingSafeEqual(sent, expected)) return new Response(null, { status: 401 });
  await runDailyJob();
  return new Response(null, { status: 204 });
}
