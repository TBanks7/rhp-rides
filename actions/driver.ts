"use server";

/**
 * What drivers can do. Anyone on the internet can call these directly, so each
 * one checks the session and the input again, and the data functions check
 * that the coordinator has approved this driver.
 */
import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { getPerson, signInPerson, type PersonViewer } from "@/lib/auth";
import { answerProblem, getDriverStatus, signUpAsDriver, signUpNewDriver } from "@/lib/drivers";
import {
  answerOffer,
  changeTrip,
  releaseRide,
  saveAnswer,
  saveProgress,
  takeRide,
} from "@/lib/matching";
import { sendNewsLater } from "@/lib/news";
import { connectionAddress, tooMany } from "@/lib/rate-limit";
import { getMyDetails, saveConsent } from "@/lib/rider";
import { directionsFor } from "@/lib/rides";
import {
  availabilitySchema,
  consentSchema,
  directionSchema,
  driverSchema,
  parseForm,
  personSchema,
  type FormState,
} from "@/lib/validation";

const SIGN_UPS_AN_HOUR = 20;
const SAVES_AN_HOUR = 60;
const TOO_MANY: FormState = {
  message: "Too many changes came from here. Wait an hour, or speak to the coordinator.",
};

const idFrom = (form: FormData, name = "id") => z.uuid().parse(form.get(name));
const goToDrive = () => redirect("/drive", RedirectType.replace);

/**
 * The approved driver using this phone. Anyone else goes to /drive, which
 * explains why, for example when the coordinator has just paused them.
 */
async function requireDriverHere(): Promise<PersonViewer> {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  const { canDrive } = await getDriverStatus(viewer);
  return canDrive ? viewer : goToDrive();
}

/** Signs up to drive, whether or not this phone knows the person. */
export async function signUpToDrive(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await getPerson();
  const driver = parseForm(driverSchema, form);
  const needsConsent = !viewer || !(await getMyDetails(viewer)).hasConsented;
  const consent = needsConsent ? parseForm(consentSchema, form) : { errors: undefined };

  if (viewer) {
    if (driver.errors || consent.errors) {
      return { errors: { ...driver.errors, ...consent.errors } };
    }
    if (await tooMany("save", viewer.personId, SAVES_AN_HOUR)) return TOO_MANY;
    if (needsConsent) await saveConsent(viewer);
    await signUpAsDriver(viewer, driver.data);
    sendNewsLater();
    return goToDrive();
  }

  const person = parseForm(personSchema, form);
  if (person.errors || driver.errors || consent.errors) {
    return { errors: { ...person.errors, ...driver.errors, ...consent.errors } };
  }
  // A box people cannot see. Only a program filling in everything answers it.
  if (form.get("website")) return goToDrive();
  if (await tooMany("new-driver", await connectionAddress(), SIGN_UPS_AN_HOUR)) {
    return TOO_MANY;
  }
  await signInPerson(await signUpNewDriver(person.data, driver.data));
  sendNewsLater();
  return goToDrive();
}

/** "Yes, I can drive", or changing that answer. */
export async function sayYes(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireDriverHere();
  const { data, errors } = parseForm(availabilitySchema, form);
  if (errors) return { errors };
  if (await tooMany("save", viewer.personId, SAVES_AN_HOUR)) return TOO_MANY;
  const release = z.array(z.uuid()).max(50).parse(form.getAll("release"));
  const cancel = z.array(directionSchema).max(2).parse(form.getAll("cancelRide"));
  const result = await saveAnswer(viewer, viewer.personId, data, release, cancel);
  sendNewsLater();
  const problem = await answerProblem(viewer, viewer.personId, result, cancel);
  if (problem) return problem;
  // Back to the ride they were about to take, if there was one.
  const ride = z.uuid().safeParse(form.get("ride"));
  redirect(ride.success ? `/drive#ride-${ride.data}` : "/drive", RedirectType.replace);
}

/** "Not this week", or "I can't make it this Sunday" with rides already taken. */
export async function sayNo(): Promise<void> {
  const viewer = await requireDriverHere();
  await saveAnswer(viewer, viewer.personId, null);
  sendNewsLater();
  goToDrive();
}

const wayFrom = (form: FormData) =>
  directionsFor(z.enum(["both", "to_church", "from_church"]).parse(form.get("direction")));

export async function takeOpenRide(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireDriverHere();
  if (await tooMany("save", viewer.personId, SAVES_AN_HOUR)) return TOO_MANY;
  const result = await takeRide(viewer, idFrom(form), wayFrom(form));
  sendNewsLater();
  refresh();
  switch (result.status) {
    case "taken":
      return { saved: true };
    case "gone":
      return { message: "Someone just took this one. Thank you!" };
    case "no-room":
      return { message: `This ride needs ${result.needs} seats and you have ${result.has}.` };
    case "not-driving":
      return { message: "First, say that you can drive that way this Sunday." };
  }
}

export async function giveRideBack(form: FormData): Promise<void> {
  const viewer = await requireDriverHere();
  await releaseRide(viewer, idFrom(form), wayFrom(form));
  sendNewsLater();
  refresh();
}

export async function replyToOffer(form: FormData): Promise<void> {
  const viewer = await requireDriverHere();
  await answerOffer(viewer, idFrom(form), form.get("answer") === "yes");
  sendNewsLater();
  refresh();
}

/** "On my way", "Picked up", "Dropped off" and undoing them. */
export async function moveAlong(form: FormData): Promise<void> {
  const viewer = await requireDriverHere();
  const step = z.enum(["on-my-way", "picked-up", "dropped-off", "undo"]);
  await saveProgress(viewer, idFrom(form), step.parse(form.get("step")));
  sendNewsLater();
  refresh();
}

export async function switchTrip(form: FormData): Promise<void> {
  const viewer = await requireDriverHere();
  await changeTrip(viewer, idFrom(form));
  refresh();
}
