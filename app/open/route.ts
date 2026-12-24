/**
 * Where a tapped notification leads. On a shared phone it first makes the right
 * person active, then opens the page the notification is about.
 *
 * Safe as a plain link: it only picks between people this phone already
 * remembers, it goes only to the pages listed here, and it changes no ride.
 */
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { switchPerson } from "@/lib/auth";

const linkSchema = z.object({ as: z.uuid(), to: z.enum(["/", "/ride", "/drive"]) });

export async function GET(request: NextRequest) {
  const { data } = linkSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  // Someone who has signed out since then starts at the home page.
  const isKnown = data !== undefined && (await switchPerson(data.as));
  redirect(isKnown ? data.to : "/");
}
