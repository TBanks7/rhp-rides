"use server";

/**
 * What riders can do. Anyone on the internet can call these directly, so each
 * one checks the session and the input again, whatever the page already did.
 */
import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import {
  clearActivePerson,
  getPerson,
  signInPerson,
  signOutPerson,
  switchPerson,
} from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { coordinatorLink, messages } from "@/lib/messages";
import { sendNewsLater } from "@/lib/news";
import { connectionAddress, tooMany } from "@/lib/rate-limit";
import {
  cancelRides,
  changeRequest,
  saveNewPersonAndRequest,
  saveNewRequest,
  type SaveResult,
} from "@/lib/requests";
import {
  getMyDetails,
  getMyRequest,
  repeatUsualRide,
  saveConsent,
  saveMyDetails,
  sayReady,
  skipThisSunday,
} from "@/lib/rider";
import type { Direction } from "@/lib/rides";
import { getThisSunday } from "@/lib/sundays";
import {
  consentSchema,
  parseForm,
  personSchema,
  rideSchema,
  type FormState,
} from "@/lib/validation";
import { waysInSentence } from "@/lib/wording";

/** Replaces the form in the phone's history, so Back does not return to a sent form. */
const goToRide = () => redirect("/ride", RedirectType.replace);

const NEW_REQUESTS_AN_HOUR = 40;
const SAVES_AN_HOUR = 60;

/** Asks for a ride, whether or not this phone knows the person. */
export async function requestRide(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await getPerson();
  const ride = parseForm(rideSchema, form);
  const sunday = await getThisSunday();

  if (viewer) {
    if (ride.errors) return { errors: ride.errors };
    if (await tooMany("save", viewer.personId, SAVES_AN_HOUR)) return TOO_MANY;
    if (!(await getMyDetails(viewer)).hasConsented) {
      const consent = parseForm(consentSchema, form);
      if (consent.errors) return { errors: consent.errors };
      await saveConsent(viewer);
    }
    const result = await saveNewRequest(viewer, viewer.personId, sunday, ride.data);
    sendNewsLater();
    if (result.status === "invalid") return { errors: result.errors };
    if (result.status === "driving") return alreadyDriving(result.directions);
    return goToRide();
  }

  const person = parseForm(personSchema, form);
  const consent = parseForm(consentSchema, form);
  if (person.errors || ride.errors || consent.errors) {
    return { errors: { ...person.errors, ...ride.errors, ...consent.errors } };
  }
  // A box people cannot see. Only a program filling in everything answers it,
  // and it is told nothing.
  if (form.get("website")) return goToRide();
  if (await tooMany("new-request", await connectionAddress(), NEW_REQUESTS_AN_HOUR)) {
    return TOO_MANY;
  }
  const result = await saveNewPersonAndRequest(null, person.data, sunday, ride.data);
  if (result.status === "invalid") return { errors: result.errors };
  if (result.personId) await signInPerson(result.personId);
  sendNewsLater();
  return goToRide();
}

const TOO_MANY: FormState = {
  message: "Too many requests came from here. Wait an hour, or speak to the coordinator.",
};

/** Nobody rides and drives the same way on one Sunday (18.7). */
const alreadyDriving = (directions: Direction[]): FormState => ({
  message: `You’re driving ${waysInSentence(directions)} this Sunday. To ride instead, change your driving first. Any riders you’ve taken that way will need another driver.`,
  goTo: { href: "/drive?answer=1", label: "Change my driving" },
});

/** Changes the active request. */
export async function changeMyRide(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  const { data, errors } = parseForm(rideSchema, form);
  if (errors) return { errors };
  if (await tooMany("save", viewer.personId, SAVES_AN_HOUR)) return TOO_MANY;

  const sunday = await getThisSunday();
  // The request is looked up from the session, never taken from the form.
  const request = await getMyRequest(viewer, sunday);
  if (!request || request.isCancelled) return goToRide();
  const result: SaveResult = await changeRequest(viewer, request.id, sunday, data);
  sendNewsLater();
  if (result.status === "invalid") return { errors: result.errors };
  if (result.status === "driving") return alreadyDriving(result.directions);
  if (result.status === "no-room") {
    const { firstName } = await getMyDetails(viewer);
    return {
      message: `Your driver doesn’t have room for ${result.extraPeople} more. Nothing has changed. Ask the coordinator to help.`,
      contactHref: coordinatorLink(
        viewer,
        messages.noRoom(firstName, formatDay(sunday.date), data.headcount),
      ),
    };
  }
  return goToRide();
}

/** "Yes, same as usual". */
export async function repeatRide(): Promise<void> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  const isSaved = await repeatUsualRide(viewer);
  sendNewsLater();
  redirect(isSaved ? "/ride" : "/ride?change=1");
}

/** "I'm ready", on the day. */
export async function tellDriverReady(form: FormData): Promise<void> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  await sayReady(viewer, z.enum(["to_church", "from_church"]).parse(form.get("direction")));
  sendNewsLater();
  refresh();
}

/** "Not this week". */
export async function skipSunday(): Promise<void> {
  const viewer = await getPerson();
  if (viewer) await skipThisSunday(viewer);
  redirect("/", RedirectType.replace);
}

export async function cancelMyRide(form: FormData): Promise<void> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  const which = z.enum(["to_church", "from_church", "all"]).parse(form.get("which"));
  const request = await getMyRequest(viewer, await getThisSunday());
  if (request) await cancelRides(viewer, request.id, which);
  sendNewsLater();
  goToRide();
}

export async function saveDetails(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  const { data, errors } = parseForm(personSchema, form);
  if (errors) return { errors };
  if (await tooMany("save", viewer.personId, SAVES_AN_HOUR)) return TOO_MANY;
  await saveMyDetails(viewer, data);
  return { saved: true };
}

// ---------------------------------------------------------------- Sharing a phone

export async function choosePerson(form: FormData): Promise<void> {
  const sessionId = z.uuid().safeParse(form.get("sessionId"));
  if (sessionId.success) await switchPerson(sessionId.data);
  redirect("/", RedirectType.replace);
}

export async function chooseSomeoneElse(): Promise<void> {
  await clearActivePerson();
  redirect("/", RedirectType.replace);
}

export async function signOut(): Promise<void> {
  const viewer = await getPerson();
  if (viewer) await signOutPerson(viewer);
  redirect("/", RedirectType.replace);
}
