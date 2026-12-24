"use server";

/**
 * Opening a private link. Open to everyone, because the link is the proof.
 * The token arrives in the body of a POST and never in an address, so it stays
 * out of logs.
 */
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { openLink, previewLink, type LinkPreview } from "@/lib/links";
import { connectionAddress, tooMany } from "@/lib/rate-limit";
import type { FormState } from "@/lib/validation";

const CHECKS_AN_HOUR = 60;
/** 32 random bytes in base64url. Anything else is not worth a database query. */
const tokenSchema = z.string().regex(/^[\w-]{43}$/);

const tooManyChecks = async () => tooMany("link", await connectionAddress(), CHECKS_AN_HOUR);

/** Whose link is this? Signs nobody in and changes nothing about them. */
export async function checkLink(token: string): Promise<LinkPreview | { status: "wait" }> {
  if (await tooManyChecks()) return { status: "wait" };
  const { data } = tokenSchema.safeParse(token);
  return data ? previewLink(data) : { status: "bad" };
}

/** "Continue as Ben". */
export async function continueWithLink(_: FormState, form: FormData): Promise<FormState> {
  if (await tooManyChecks()) {
    return { message: "Too many tries came from here. Wait an hour, then try again." };
  }
  const token = tokenSchema.safeParse(form.get("token"));
  if (!token.success) return { message: OLD_LINK };
  const digits = form.get("digits");
  const result = await openLink(token.data, typeof digits === "string" ? digits.trim() : "");
  if (result.status === "bad") return { message: OLD_LINK };
  if (result.status === "wrong-digits") {
    const { triesLeft } = result;
    return {
      errors: {
        digits: `Those don’t match. You have ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`,
      },
    };
  }
  redirect(result.isDriver ? "/drive" : "/", RedirectType.replace);
}

const OLD_LINK = "This link no longer works. Ask the coordinator for a new one.";
