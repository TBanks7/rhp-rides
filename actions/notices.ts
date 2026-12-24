"use server";

/**
 * Turning notifications on and off, and signing in to the Home Screen app with
 * a code. Riders, drivers and the coordinator all use these, so each action
 * looks up whoever is asking from their own cookie.
 */
import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { getCoordinator, getPerson } from "@/lib/auth";
import { createCode, redeemCode } from "@/lib/codes";
import { forgetDevice, renewDevice, saveDevice, saveNoticeChoice } from "@/lib/push";
import { connectionAddress, tooMany } from "@/lib/rate-limit";
import { codeSchema, deviceSchema, parseForm, type FormState } from "@/lib/validation";

/** Whose notifications these are. One device can have both kinds (18.8). */
export type NoticesFor = "person" | "coordinator";

const CHANGES_AN_HOUR = 60;

async function viewerFor(who: unknown) {
  if (who === "coordinator") return getCoordinator();
  return who === "person" ? getPerson() : null;
}

/** Turns notifications on here. False means it did not work. */
export async function turnOnNotices(who: NoticesFor, device: unknown): Promise<boolean> {
  const viewer = await viewerFor(who);
  const { data } = deviceSchema.safeParse(device);
  if (!viewer || !data) return false;
  if (await tooMany("notices", viewer.sessionId, CHANGES_AN_HOUR)) return false;
  await saveDevice(viewer, data);
  return true;
}

/** Keeps them on if they were on. Pages call this when they open, and nothing else changes. */
export async function renewNotices(who: NoticesFor, device: unknown): Promise<boolean> {
  const viewer = await viewerFor(who);
  const { data } = deviceSchema.safeParse(device);
  return viewer && data ? renewDevice(viewer, data) : false;
}

export async function turnOffNotices(who: NoticesFor): Promise<void> {
  const viewer = await viewerFor(who);
  if (viewer) await forgetDevice(viewer);
}

/** One switch on "My details". */
export async function chooseNotices(form: FormData): Promise<void> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  const which = z.enum(["weeklyReminder", "openRides"]).parse(form.get("which"));
  const isOn = form.get("on") === "yes";
  await saveNoticeChoice(
    viewer,
    which === "openRides" ? { openRides: isOn } : { weeklyReminder: isOn },
  );
  refresh();
}

/** "Not now". */
export async function askAboutNoticesLater(): Promise<void> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  await saveNoticeChoice(viewer, "not-now");
  refresh();
}

// ---------------------------------------------------------------- Codes

const CODES_AN_HOUR = 10;
const TRIES_AN_HOUR = 20;
const TRIES_FROM_EVERYWHERE = 100;

export type ShownCode = { code: string } | { message: string };

/** Shows a new code to the person using this phone. */
export async function showCode(): Promise<ShownCode> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  if (await tooMany("show-code", viewer.personId, CODES_AN_HOUR)) {
    return { message: "You’ve made a lot of codes. Wait an hour, then try again." };
  }
  return { code: await createCode(viewer) };
}

/** Signs this phone in with a code from another one. */
export async function enterCode(_: FormState, form: FormData): Promise<FormState> {
  const { data, errors } = parseForm(codeSchema, form);
  if (errors) return { errors, needsDigits: form.has("digits") };
  // Counted separately, so one busy connection cannot use up everyone's tries.
  if (await tooMany("code", await connectionAddress(), TRIES_AN_HOUR)) return TOO_MANY_TRIES;
  if (await tooMany("code", "everyone", TRIES_FROM_EVERYWHERE)) return TOO_MANY_TRIES;

  const result = await redeemCode(data.code, data.digits);
  if (result.status === "needs-digits") {
    return {
      needsDigits: true,
      errors: form.has("digits") ? { digits: "Enter the last 4 numbers" } : undefined,
    };
  }
  if (result.status === "bad") {
    return { message: "That didn’t match. Get a new code on your other screen and try again." };
  }
  redirect(result.isDriver ? "/drive" : "/", RedirectType.replace);
}

const TOO_MANY_TRIES: FormState = {
  message: "Too many tries. Wait an hour, or ask the coordinator for your private link.",
};
