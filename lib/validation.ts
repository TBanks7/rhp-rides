/**
 * Checks for everything people type, written once and used twice: in the
 * browser for quick help, and on the server, where it counts.
 *
 * Every message says how to fix the problem.
 */
import { z } from "zod";
import type { Direction } from "./rides";

// ---------------------------------------------------------------- Phones

/**
 * Turns a typed phone number into international format, such as +17055550111.
 * Ten digits mean Canada or the US. Others need a + and the country code,
 * because some members use overseas numbers. Undefined means it is not a phone.
 */
export function normalisePhone(typed: string): string | undefined {
  const compact = typed.replace(/[\s().\-\u2010-\u2015]/g, "").replace(/^00/, "+");
  if (!/^\+?\d+$/.test(compact)) return undefined;

  if (!compact.startsWith("+")) {
    const local = compact.length === 11 ? compact.replace(/^1/, "") : compact;
    return /^[2-9]\d{9}$/.test(local) ? `+1${local}` : undefined;
  }
  if (compact.startsWith("+1")) return /^\+1[2-9]\d{9}$/.test(compact) ? compact : undefined;
  return /^\+[2-9]\d{7,14}$/.test(compact) ? compact : undefined;
}

/** "+17055550111" becomes "705-555-0111". Overseas numbers stay as they are. */
export function formatPhone(phone: string): string {
  return phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
}

// ---------------------------------------------------------------- Single answers

/** One line of text, tidied: no line breaks or invisible control characters. */
const line = (max: number, tooLong: string) =>
  z
    .string()
    .transform((text) => text.replace(/[\p{Cc}\s]+/gu, " ").trim())
    .pipe(z.string().max(max, tooLong));

const name = (which: string) =>
  line(50, "Use 50 letters or fewer").pipe(z.string().min(1, `Enter your ${which} name`));

const phone = z.string().transform((typed, context) => {
  const normalised = normalisePhone(typed);
  if (normalised) return normalised;
  context.addIssue({
    code: "custom",
    message: "Enter a 10-digit phone number, or start with + and the country code",
  });
  return z.NEVER;
});

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time");

/** A landmark's ID, or "unsure", which is stored as empty. */
const landmark = z
  .union([z.uuid(), z.literal("unsure")], {
    error: "Choose the nearest place, or “I’m not sure”",
  })
  .transform((value) => (value === "unsure" ? null : value));

// ---------------------------------------------------------------- Forms

export const personSchema = z.object({
  firstName: name("first"),
  lastName: name("last"),
  phone,
});

export const whereSchema = z.object({
  landmarkId: landmark,
  address: line(150, "Use 150 letters or fewer").pipe(
    z.string().min(5, "Enter your street number and name"),
  ),
  unit: line(30, "Use 30 letters or fewer").default(""),
});

export const tripSchema = z.object({
  headcount: z.coerce.number().int().min(1, "Choose at least 1").max(8, "Choose 8 or fewer"),
  direction: z.enum(["both", "to_church", "from_church"], { error: "Choose which way" }),
  /** Empty for "Home only". lib/requests.ts checks it against that Sunday's window. */
  readyFrom: clockTime.or(z.literal("")).default(""),
  carSeat: z.enum(["none", "bringing", "needed"], { error: "Choose one" }),
  adultTravelling: z
    .enum(["yes", "no"], { error: "Choose yes or no" })
    .transform((answer) => answer === "yes"),
  note: line(200, "Use 200 letters or fewer").default(""),
});

export const consentSchema = z.object({
  consent: z.literal("on", { error: "Tick this box to go on" }),
});

export const directionSchema = z.enum(["to_church", "from_church"]);

export const rideSchema = whereSchema.extend(tripSchema.shape);

// ---------------------------------------------------------------- Drivers

const seats = z.coerce.number().int().min(1, "Choose at least 1").max(7, "Choose 7 or fewer");
const drivesFrom = z.uuid({ error: "Choose the nearest place" });
const ticked = (message: string) => z.literal("on", { error: message });

/** Sign-up, apart from the name and number, which a known person already gave. */
export const driverSchema = z.object({
  landmarkId: drivesFrom,
  seats,
  licence: ticked("Tick this box if you hold a valid licence"),
  insured: ticked("Tick this box if your vehicle is insured"),
  private: ticked("Tick this box to go on"),
});

/** The coordinator correcting someone's details. */
export const personEditSchema = personSchema.extend({ landmarkId: landmark });

/** "Can you drive this Sunday?" */
export const availabilitySchema = z
  .object({
    seats,
    landmarkId: drivesFrom,
    direction: z.enum(["both", "to_church", "from_church"], { error: "Choose which way" }),
    twoTrips: z
      .literal("on")
      .optional()
      .transform((tick) => tick === "on"),
  })
  .transform(({ direction, ...answer }) => ({
    ...answer,
    toChurch: direction !== "from_church",
    fromChurch: direction !== "to_church",
  }));

export type DriverInput = z.infer<typeof driverSchema>;
export type AvailabilityInput = z.infer<typeof availabilitySchema>;

export type PersonInput = z.infer<typeof personSchema>;
export type RideInput = z.infer<typeof rideSchema>;

const zone = z.enum(["north", "south", "east", "west", "downtown"], {
  error: "Choose an area",
});

export const landmarkSchema = z.object({
  name: line(60, "Use 60 letters or fewer").pipe(z.string().min(2, "Enter a name")),
  zone,
});

const timesShape = {
  serviceTime: clockTime,
  pickupStart: clockTime,
  pickupEnd: clockTime,
  cutoffTime: clockTime,
};

/** Times are "HH:MM", so comparing them as text works. */
const timesInOrder = (
  times: { serviceTime: string; pickupStart: string; pickupEnd: string },
  context: z.RefinementCtx,
) => {
  const problem = (field: string, message: string) =>
    context.addIssue({ code: "custom", path: [field], message });
  if (times.pickupEnd <= times.pickupStart) {
    problem("pickupEnd", "Pickup must end after it starts");
  } else if (times.pickupEnd > times.serviceTime) {
    problem("pickupEnd", "Pickup must end by the service time");
  }
};

export const defaultTimesSchema = z.object(timesShape).superRefine(timesInOrder);

export const sundaySchema = z
  .object({
    ...timesShape,
    notice: line(200, "Use 200 letters or fewer").default(""),
    isCancelled: z
      .literal("on")
      .optional()
      .transform((ticked) => ticked === "on"),
  })
  .superRefine(timesInOrder);

export type DefaultTimes = z.infer<typeof defaultTimesSchema>;
export type SundayInput = z.infer<typeof sundaySchema>;

// ---------------------------------------------------------------- Notifications

/**
 * The push services of Google, Mozilla, Apple and Microsoft. Anything else is
 * refused, or the server could be made to send requests wherever someone liked.
 */
export function isPushService(address: string): boolean {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url?.protocol !== "https:" || url.port || url.username || url.password) return false;
  return (
    url.hostname === "fcm.googleapis.com" ||
    [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"].some((service) =>
      url.hostname.endsWith(service),
    )
  );
}

/** Where a browser says its notifications should go. The keys lock each message for it. */
export const deviceSchema = z.object({
  endpoint: z.string().max(1000).refine(isPushService),
  keys: z.object({
    p256dh: z.string().regex(/^[\w-]{87}=?$/),
    auth: z.string().regex(/^[\w-]{22}(==)?$/),
  }),
});
export type DeviceInput = z.infer<typeof deviceSchema>;

export const codeSchema = z.object({
  code: z
    .string()
    .transform((typed) => typed.replace(/\s/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Enter the 6 numbers")),
  digits: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, "Enter the last 4 numbers")
    .default(""),
});

// ---------------------------------------------------------------- Results

/** One message for each field with a problem. */
export type FieldErrors = Record<string, string>;

/** What a form gets back. Nothing to show means it worked. */
export type FormState = {
  errors?: FieldErrors;
  message?: string;
  /** A way out when the app cannot do it, such as a WhatsApp message. */
  contactHref?: string;
  /** Set when the person must confirm a consequence first. */
  confirm?: string;
  saved?: boolean;
  /** Rides a driver has to choose between, because their seats no longer fit them all. */
  release?: { id: string; label: string; must: boolean }[];
  /** Rides a driver asked for themselves, which they have to cancel to drive that way. */
  cancelRide?: Direction[];
  /** Where to go to fix a problem first. */
  goTo?: { href: string; label: string };
  /** The code belongs to a driver, who must also prove it is their number. */
  needsDigits?: boolean;
  /** A new private link. Shown once, because only its hash is kept. */
  link?: { url: string; whatsappHref: string };
};

type Parsed<T> = { data: T; errors?: undefined } | { data?: undefined; errors: FieldErrors };

/** Checks form data, giving either clean values or the first message for each field. */
export function parseForm<Schema extends z.ZodType>(
  schema: Schema,
  form: FormData,
): Parsed<z.infer<Schema>> {
  // Files are never expected, so anything that is not text is dropped.
  const entries = [...form.entries()].filter(([, value]) => typeof value === "string");
  const result = schema.safeParse(Object.fromEntries(entries));
  if (result.success) return { data: result.data };

  const errors: FieldErrors = {};
  for (const issue of result.error.issues) errors[issue.path.join(".")] ??= issue.message;
  return { errors };
}
