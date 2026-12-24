"use server";

/**
 * What the coordinator can do. Each action checks the coordinator's session
 * itself, because a page check does not protect an action.
 */
import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { getCoordinator, signInCoordinator, signOutCoordinator } from "@/lib/auth";
import { addRequest, cancelAnyRide, changeAnyRequest, openToDrivers } from "@/lib/board";
import { answerProblem } from "@/lib/drivers";
import {
  addStarterLandmarks,
  moveLandmark,
  saveLandmark,
  setLandmarkShown,
} from "@/lib/landmarks";
import { createLink, setDriverStatus } from "@/lib/links";
import { offerRide, saveAnswer, takeDriverOff } from "@/lib/matching";
import { sendNewsLater } from "@/lib/news";
import { getPersonPage, savePerson } from "@/lib/people";
import { connectionAddress } from "@/lib/rate-limit";
import type { SaveResult } from "@/lib/requests";
import { directionsFor } from "@/lib/rides";
import { saveDefaultTimes, saveSunday } from "@/lib/sundays";
import {
  availabilitySchema,
  defaultTimesSchema,
  directionSchema,
  landmarkSchema,
  parseForm,
  personEditSchema,
  personSchema,
  rideSchema,
  sundaySchema,
  type FieldErrors,
  type FormState,
} from "@/lib/validation";
import { waysInSentence } from "@/lib/wording";

/** The signed-in coordinator, or straight to the login page. */
async function requireSignIn() {
  return (await getCoordinator()) ?? redirect("/board/login");
}

const idFrom = (form: FormData, name = "id") => z.uuid().parse(form.get(name));

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const password = form.get("password");
  // The length limit stops someone sending megabytes to be hashed.
  if (typeof password !== "string" || !password || password.length > 200) {
    return { errors: { password: "Enter the coordinator password" } };
  }
  const result = await signInCoordinator(password, await connectionAddress());
  if (result === "wrong") return { errors: { password: "That password isn’t right" } };
  if (result !== "ok") {
    const { waitSeconds } = result;
    const wait =
      waitSeconds < 90
        ? `${waitSeconds} ${waitSeconds === 1 ? "second" : "seconds"}`
        : `${Math.ceil(waitSeconds / 60)} minutes`;
    return { errors: { password: `Too many tries. Wait ${wait}, then try again.` } };
  }
  redirect("/board", RedirectType.replace);
}

export async function signOutHere(): Promise<void> {
  await signOutCoordinator(await requireSignIn(), false);
  redirect("/board/login", RedirectType.replace);
}

export async function signOutEverywhere(): Promise<void> {
  await signOutCoordinator(await requireSignIn(), true);
  redirect("/board/login", RedirectType.replace);
}

// ---------------------------------------------------------------- Requests

function toFormState(result: SaveResult): FormState | null {
  if (result.status === "invalid") return { errors: result.errors };
  if (result.status === "no-room") {
    return {
      message: `The driver doesn’t have room for ${result.extraPeople} more. Nothing has changed.`,
    };
  }
  if (result.status === "driving") {
    return {
      message: `They’re driving ${waysInSentence(result.directions)} this Sunday. Change that first. Nothing has been saved.`,
      goTo: { href: `/board/people/${result.personId}`, label: "Change their driving" },
    };
  }
  if (result.status === "not-found") {
    return { message: "This request can’t be changed any more." };
  }
  return null;
}

/** Adds a request for someone who phoned or texted. */
export async function addRide(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const ride = parseForm(rideSchema, form);
  const told: FieldErrors =
    form.get("told") === "on" ? {} : { told: "Tell them first, then tick this box" };

  if (form.get("personId")) {
    if (ride.errors || told.told) return { errors: { ...ride.errors, ...told } };
    const result = await addRequest(viewer, { personId: idFrom(form, "personId") }, ride.data);
    const problem = toFormState(result);
    if (problem) return problem;
  } else {
    const person = parseForm(personSchema, form);
    if (person.errors || ride.errors || told.told) {
      return { errors: { ...person.errors, ...ride.errors, ...told } };
    }
    const problem = toFormState(await addRequest(viewer, { person: person.data }, ride.data));
    if (problem) return problem;
  }
  sendNewsLater();
  redirect("/board", RedirectType.replace);
}

export async function changeRide(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const { data, errors } = parseForm(rideSchema, form);
  if (errors) return { errors };
  const id = idFrom(form, "requestId");
  const problem = toFormState(await changeAnyRequest(viewer, id, data));
  sendNewsLater();
  if (problem) return problem;
  redirect(`/board/request/${id}`, RedirectType.replace);
}

export async function openRide(form: FormData): Promise<void> {
  await openToDrivers(await requireSignIn(), idFrom(form));
  sendNewsLater();
  refresh();
}

export async function cancelRide(form: FormData): Promise<void> {
  const viewer = await requireSignIn();
  const which = z.enum(["to_church", "from_church", "all"]).parse(form.get("which"));
  await cancelAnyRide(viewer, idFrom(form), which);
  sendNewsLater();
  refresh();
}

/** Asks one driver to take a ride, or puts it in their car if they already agreed. */
export async function chooseDriver(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const driver = z.uuid().safeParse(form.get("driverId"));
  if (!driver.success) return { errors: { driverId: "Choose a driver" } };
  const way = z.enum(["both", "to_church", "from_church"]).parse(form.get("direction"));
  const result = await offerRide(
    viewer,
    idFrom(form, "requestId"),
    driver.data,
    directionsFor(way),
    form.get("agreed") === "on",
  );
  sendNewsLater();
  refresh();
  switch (result.status) {
    case "taken":
      return { saved: true };
    case "gone":
      return { message: "This ride has just changed. Check it above." };
    case "no-room":
      return {
        message: `They have ${result.has} seats free that way and this needs ${result.needs}.`,
      };
    case "not-driving":
      return { message: "That driver isn’t going that way this Sunday." };
  }
}

/** Withdraws an offer, or takes a driver off a ride. */
export async function removeDriver(form: FormData): Promise<void> {
  const viewer = await requireSignIn();
  const direction = z.enum(["to_church", "from_church"]).parse(form.get("direction"));
  await takeDriverOff(viewer, idFrom(form), direction);
  sendNewsLater();
  refresh();
}

// ---------------------------------------------------------------- People

/** Approves a driver and gives back their private link, which is shown once. */
export async function approveDriver(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const link = await createLink(viewer, idFrom(form), true);
  sendNewsLater();
  refresh();
  return link ? { link } : { message: "They can’t be approved now. Refresh the page." };
}

export async function replaceLink(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const id = idFrom(form);
  if (form.get("confirmed") !== "yes") {
    return {
      confirm: "Their old link will stop working and their phones will be signed out.",
    };
  }
  const link = await createLink(viewer, id, false);
  return link ? { link } : { message: "This person has no phone number." };
}

export async function changeDriverStatus(form: FormData): Promise<void> {
  const viewer = await requireSignIn();
  const status = z.enum(["approved", "paused", "declined", "none"]).parse(form.get("status"));
  await setDriverStatus(viewer, idFrom(form), status);
  sendNewsLater();
  refresh();
}

export async function changePerson(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const { data, errors } = parseForm(personEditSchema, form);
  if (errors) return { errors };
  await savePerson(viewer, idFrom(form), data);
  refresh();
  return { saved: true };
}

/** Records a driver's answer for this Sunday when they gave it by phone. */
export async function answerForDriver(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const id = idFrom(form);
  const { data, errors } = parseForm(availabilitySchema, form);
  if (errors) return { errors };
  if ((await getPersonPage(viewer, id))?.status !== "approved") return NOT_A_DRIVER;
  const release = z.array(z.uuid()).max(50).parse(form.getAll("release"));
  const cancel = z.array(directionSchema).max(2).parse(form.getAll("cancelRide"));
  const result = await saveAnswer(viewer, id, data, release, cancel);
  sendNewsLater();
  const problem = await answerProblem(viewer, id, result, cancel);
  if (problem) return problem;
  refresh();
  return { saved: true };
}

const NOT_A_DRIVER: FormState = { message: "This person isn’t an approved driver now." };

export async function answerNoForDriver(form: FormData): Promise<void> {
  const viewer = await requireSignIn();
  const id = idFrom(form);
  if ((await getPersonPage(viewer, id))?.status === "approved") {
    await saveAnswer(viewer, id, null);
    sendNewsLater();
  }
  refresh();
}

// ---------------------------------------------------------------- Settings

export async function changeSunday(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const { data, errors } = parseForm(sundaySchema, form);
  if (errors) return { errors };
  const result = await saveSunday(viewer, idFrom(form), data, form.get("confirmed") === "yes");
  if (!result.saved) return { confirm: result.warning };
  sendNewsLater();
  refresh();
  return { saved: true };
}

export async function changeDefaultTimes(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const { data, errors } = parseForm(defaultTimesSchema, form);
  if (errors) return { errors };
  await saveDefaultTimes(viewer, data);
  refresh();
  return { saved: true };
}

/** Adds a landmark, or changes one when the form carries an ID. */
export async function changeLandmark(_: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireSignIn();
  const { data, errors } = parseForm(landmarkSchema, form);
  if (errors) return { errors };
  const isSaved = await saveLandmark(viewer, form.get("id") ? idFrom(form) : null, data);
  if (!isSaved) return { errors: { name: "There is already a landmark with this name" } };
  refresh();
  return { saved: true };
}

export async function showOrHideLandmark(form: FormData): Promise<void> {
  await setLandmarkShown(await requireSignIn(), idFrom(form), form.get("show") === "yes");
  refresh();
}

export async function reorderLandmark(form: FormData): Promise<void> {
  await moveLandmark(await requireSignIn(), idFrom(form), form.get("step") === "up" ? -1 : 1);
  refresh();
}

export async function addStarterList(): Promise<void> {
  await addStarterLandmarks(await requireSignIn());
  refresh();
}
