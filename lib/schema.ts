/**
 * Every database table, in one place. `npm run db:generate` turns changes here
 * into a SQL migration in drizzle/.
 *
 * Two habits to know:
 * - Columns ending in _encrypted, _hash or _lookup never hold readable values.
 *   See lib/crypto.ts.
 * - Rules that must never be broken are database constraints as well as code,
 *   so a bug in the app cannot save something impossible.
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const zone = pgEnum("zone", ["north", "south", "east", "west", "downtown"]);
export const driverStatus = pgEnum("driver_status", [
  "none",
  "pending",
  "approved",
  "paused",
  "declined",
]);
export const direction = pgEnum("direction", ["to_church", "from_church"]);
export const usualDirection = pgEnum("usual_direction", ["both", "to_church", "from_church"]);
export const legStatus = pgEnum("leg_status", [
  "held",
  "open",
  "offered",
  "confirmed",
  "picked_up",
  "completed",
  "cancelled",
]);
export const carSeat = pgEnum("car_seat", ["none", "bringing", "needed"]);
export const requestSource = pgEnum("request_source", ["rider", "coordinator"]);
export const sessionRole = pgEnum("session_role", ["person", "coordinator"]);
export const actorRole = pgEnum("actor_role", ["person", "coordinator", "system"]);

/** A real moment, always stored with its time zone. */
const moment = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => moment("created_at").notNull().defaultNow();
const updatedAt = () =>
  moment("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ---------------------------------------------------------------- Sundays and places

/** One row per Sunday. Clock times are Toronto wall-clock times on that date. */
export const services = pgTable(
  "services",
  {
    id: id(),
    // Unique, so two people opening the app together cannot create it twice.
    serviceDate: date("service_date").notNull().unique(),
    serviceTime: time("service_time").notNull(),
    pickupStart: time("pickup_start").notNull(),
    pickupEnd: time("pickup_end").notNull(),
    cutoffAt: moment("cutoff_at").notNull(),
    notice: text("notice"),
    isCancelled: boolean("is_cancelled").notNull().default(false),
    /** Matches cancelled_at on the requests it cancelled, so the board can list who to tell. */
    cancelledAt: moment("cancelled_at"),
    /** When the service or pickup times last changed, so people can be told once. */
    timesChangedAt: moment("times_changed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("services_is_sunday", sql`extract(isodow from ${table.serviceDate}) = 7`),
    check("services_window_order", sql`${table.pickupStart} < ${table.pickupEnd}`),
  ],
);

/** Default times for new Sundays. Only ever one row. */
export const appSettings = pgTable(
  "app_settings",
  {
    id: integer("id").primaryKey().default(1),
    serviceTime: time("service_time").notNull().default("10:00"),
    pickupStart: time("pickup_start").notNull().default("09:00"),
    pickupEnd: time("pickup_end").notNull().default("10:00"),
    /** A time on the Saturday before. */
    cutoffTime: time("cutoff_time").notNull().default("20:00"),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("app_settings_one_row", sql`${table.id} = 1`),
    check("app_settings_window_order", sql`${table.pickupStart} < ${table.pickupEnd}`),
  ],
);

/** Well-known spots. People see the name. The zone stays behind the scenes. */
export const landmarks = pgTable("landmarks", {
  id: id(),
  name: text("name").notNull().unique(),
  zone: zone("zone").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------- People and access

/**
 * Riders and drivers. One person can be both.
 *
 * Personal fields can be empty because "Delete my information" clears them but
 * keeps the row, so past counts still add up. `erasedAt` marks those rows.
 */
export const people = pgTable(
  "people",
  {
    id: id(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    phoneEncrypted: text("phone_encrypted"),
    // Deliberately not unique: families share a number.
    phoneLookup: text("phone_lookup"),
    addressEncrypted: text("address_encrypted"),
    landmarkId: uuid("landmark_id").references(() => landmarks.id),
    usualHeadcount: smallint("usual_headcount"),
    usualDirection: usualDirection("usual_direction"),
    driverStatus: driverStatus("driver_status").notNull().default("none"),
    usualSeats: smallint("usual_seats"),
    drivesFromLandmarkId: uuid("drives_from_landmark_id").references(() => landmarks.id),
    approvedAt: moment("approved_at"),
    /** When they said they have a licence and insurance, and will keep riders' details private. */
    driverAgreedAt: moment("driver_agreed_at"),
    linkTokenHash: text("link_token_hash").unique(),
    /**
     * Wrong "last four digits" answers for the current link. Kept here, not in
     * rate_limits, because it must not reset with time: after five the
     * person needs a new link.
     */
    linkFailedAttempts: smallint("link_failed_attempts").notNull().default(0),
    consentedAt: moment("consented_at"),
    lastActiveAt: moment("last_active_at").notNull().defaultNow(),
    erasedAt: moment("erased_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("people_phone_lookup_idx").on(table.phoneLookup),
    index("people_landmark_id_idx").on(table.landmarkId),
    index("people_drives_from_landmark_id_idx").on(table.drivesFromLandmarkId),
    index("people_driver_status_idx").on(table.driverStatus),
    check("people_usual_headcount_range", sql`${table.usualHeadcount} between 1 and 8`),
    check("people_usual_seats_range", sql`${table.usualSeats} between 1 and 7`),
    check(
      "people_present_or_erased",
      sql`${table.erasedAt} is not null or (${table.firstName} is not null and ${table.lastName} is not null and ${table.phoneEncrypted} is not null and ${table.phoneLookup} is not null)`,
    ),
    // An erased row must really be empty.
    check(
      "people_erased_is_empty",
      sql`${table.erasedAt} is null or (${table.firstName} is null and ${table.lastName} is null and ${table.phoneEncrypted} is null and ${table.phoneLookup} is null and ${table.addressEncrypted} is null and ${table.linkTokenHash} is null)`,
    ),
  ],
);

/** Signed-in devices. The browser holds the token and we hold only its hash. */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull().unique(),
    role: sessionRole("role").notNull(),
    personId: uuid("person_id").references(() => people.id, { onDelete: "cascade" }),
    /**
     * Coordinator only: a fingerprint of the password in force at sign-in.
     * When the password changes, old sessions stop matching and end.
     */
    passwordFingerprint: text("password_fingerprint"),
    phoneConfirmed: boolean("phone_confirmed").notNull().default(false),
    expiresAt: moment("expires_at").notNull(),
    lastUsedAt: moment("last_used_at").notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    index("sessions_person_id_idx").on(table.personId),
    index("sessions_expires_at_idx").on(table.expiresAt),
    check(
      "sessions_role_matches",
      sql`(${table.role} = 'person' and ${table.personId} is not null and ${table.passwordFingerprint} is null) or (${table.role} = 'coordinator' and ${table.personId} is null and ${table.passwordFingerprint} is not null)`,
    ),
  ],
);

/** Short codes for moving to the iPhone Home Screen app. */
export const deviceCodes = pgTable(
  "device_codes",
  {
    id: id(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    /** The phone showing the code had opened their private link (18.7). */
    phoneConfirmed: boolean("phone_confirmed").notNull().default(false),
    expiresAt: moment("expires_at").notNull(),
    usedAt: moment("used_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index("device_codes_person_id_idx").on(table.personId),
    index("device_codes_code_hash_idx").on(table.codeHash),
  ],
);

/** Counts attempts per time window. Keys are hashed, so no raw IP address is kept. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    keyHash: text("key_hash").notNull(),
    windowStart: moment("window_start").notNull(),
    count: integer("count").notNull().default(1),
    /** Sign-in delays grow with each wrong password, counted from this moment. */
    lastAttemptAt: moment("last_attempt_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.keyHash, table.windowStart] }),
    index("rate_limits_last_attempt_at_idx").on(table.lastAttemptAt),
  ],
);

/** Who did what, by ID only. Never put names, phones, addresses or message text here. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    actorRole: actorRole("actor_role").notNull(),
    actorPersonId: uuid("actor_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_log_actor_person_id_idx").on(table.actorPersonId),
    index("audit_log_target_id_idx").on(table.targetId),
    index("audit_log_created_at_idx").on(table.createdAt),
  ],
);

// ---------------------------------------------------------------- Rides

/** A driver's answer for one Sunday. */
export const availability = pgTable(
  "availability",
  {
    id: id(),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id),
    isAvailable: boolean("is_available").notNull(),
    seats: smallint("seats"),
    landmarkId: uuid("landmark_id").references(() => landmarks.id),
    toChurch: boolean("to_church").notNull().default(false),
    fromChurch: boolean("from_church").notNull().default(false),
    maxTrips: smallint("max_trips").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique("availability_one_per_sunday").on(table.serviceId, table.personId),
    index("availability_person_id_idx").on(table.personId),
    index("availability_landmark_id_idx").on(table.landmarkId),
    check("availability_seats_range", sql`${table.seats} between 1 and 7`),
    check("availability_trips_range", sql`${table.maxTrips} in (1, 2)`),
    check(
      "availability_yes_is_complete",
      sql`not ${table.isAvailable} or (${table.seats} is not null and (${table.toChurch} or ${table.fromChurch}))`,
    ),
  ],
);

/** A rider's "Not this week", so they are not reminded again for that Sunday. */
export const riderSkips = pgTable(
  "rider_skips",
  {
    id: id(),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    unique("rider_skips_one_per_sunday").on(table.serviceId, table.personId),
    index("rider_skips_person_id_idx").on(table.personId),
  ],
);

/** One group asking for a ride on one Sunday. */
export const rideRequests = pgTable(
  "ride_requests",
  {
    id: id(),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id),
    headcount: smallint("headcount").notNull(),
    /** Toronto wall-clock time. Empty when they only need a ride home. */
    readyFrom: time("ready_from"),
    /** Empty means "I'm not sure". */
    landmarkId: uuid("landmark_id").references(() => landmarks.id),
    /** Erased 30 days after the service. */
    addressEncrypted: text("address_encrypted"),
    carSeat: carSeat("car_seat").notNull().default("none"),
    adultTravelling: boolean("adult_travelling").notNull(),
    noteEncrypted: text("note_encrypted"),
    isLate: boolean("is_late").notNull().default(false),
    source: requestSource("source").notNull().default("rider"),
    /** Set when the coordinator splits a group that is too big for one car. */
    splitFromId: uuid("split_from_id").references((): AnyPgColumn => rideRequests.id),
    cancelledAt: moment("cancelled_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // One active request each. Cancelled ones and coordinator splits don't count.
    uniqueIndex("ride_requests_one_active")
      .on(table.serviceId, table.personId)
      .where(sql`${table.cancelledAt} is null and ${table.splitFromId} is null`),
    // Lets ride_legs prove that its Sunday matches its request's Sunday.
    unique("ride_requests_id_service").on(table.id, table.serviceId),
    index("ride_requests_person_id_idx").on(table.personId),
    index("ride_requests_landmark_id_idx").on(table.landmarkId),
    index("ride_requests_split_from_id_idx").on(table.splitFromId),
    check("ride_requests_headcount_range", sql`${table.headcount} between 1 and 8`),
  ],
);

/** One direction of a request. Each is matched to a driver separately. */
export const rideLegs = pgTable(
  "ride_legs",
  {
    id: id(),
    requestId: uuid("request_id").notNull(),
    /** Copied from the request, so seat counts need no join. */
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id),
    direction: direction("direction").notNull(),
    status: legStatus("status").notNull(),
    driverId: uuid("driver_id").references(() => people.id),
    tripNumber: smallint("trip_number"),
    confirmedAt: moment("confirmed_at"),
    /** Set when a driver backs out. The board puts these riders first. */
    releasedAt: moment("released_at"),
    /** Set when the coordinator asks a driver. Stays once they accept. */
    offeredAt: moment("offered_at"),
    /** The coordinator, not a driver, last put this ride in a car or took it out. */
    byCoordinator: boolean("by_coordinator").notNull().default(false),
    /** Set when a driver turns down an offer. Only the coordinator sees this. */
    offerDeclinedAt: moment("offer_declined_at"),
    /** Who had this ride, or was offered it, most recently. Stays after they give it back. */
    lastDriverId: uuid("last_driver_id").references(() => people.id),
    /** Set when the rider changes something. The driver's card shows "Updated". */
    detailsChangedAt: moment("details_changed_at"),
    /** The rider tapped "I'm ready". Per direction, as the drivers can differ. */
    riderReadyAt: moment("rider_ready_at"),
    /** The driver tapped "On my way". */
    onMyWayAt: moment("on_my_way_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: "ride_legs_request_same_sunday_fk",
      columns: [table.requestId, table.serviceId],
      foreignColumns: [rideRequests.id, rideRequests.serviceId],
    }),
    // Cancelled legs don't count, so someone can cancel only their ride home
    // and then ask for it again.
    uniqueIndex("ride_legs_one_active_per_direction")
      .on(table.requestId, table.direction)
      .where(sql`${table.status} <> 'cancelled'`),
    index("ride_legs_request_id_idx").on(table.requestId, table.serviceId),
    index("ride_legs_service_status_idx").on(table.serviceId, table.status),
    index("ride_legs_driver_id_idx").on(table.driverId, table.serviceId),
    index("ride_legs_last_driver_id_idx").on(table.lastDriverId, table.serviceId),
    check("ride_legs_trip_range", sql`${table.tripNumber} in (1, 2)`),
    check(
      "ride_legs_driver_matches_status",
      sql`case
        when ${table.status} in ('offered', 'confirmed', 'picked_up', 'completed') then ${table.driverId} is not null and ${table.tripNumber} is not null
        when ${table.status} in ('open', 'held') then ${table.driverId} is null and ${table.tripNumber} is null
        else true
      end`,
    ),
  ],
);

// ---------------------------------------------------------------- Notifications

/**
 * Where to send notices. One row for each signed-in person on each device, so a
 * family sharing a phone has one row each, all with the same endpoint. So does a
 * coordinator who also drives.
 *
 * Signing out deletes the session, which deletes this too. A coordinator's
 * session row must therefore outlive its 12 hours while it has a row here (18.8).
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .unique()
      .references(() => sessions.id, { onDelete: "cascade" }),
    personId: uuid("person_id").references(() => people.id, { onDelete: "cascade" }),
    role: sessionRole("role").notNull(),
    endpointEncrypted: text("endpoint_encrypted").notNull(),
    endpointHash: text("endpoint_hash").notNull(),
    keysEncrypted: text("keys_encrypted").notNull(),
    createdAt: createdAt(),
    lastSuccessAt: moment("last_success_at"),
  },
  (table) => [
    index("push_subscriptions_endpoint_hash_idx").on(table.endpointHash),
    index("push_subscriptions_person_id_idx").on(table.personId),
    check(
      "push_subscriptions_role_matches",
      sql`(${table.role} = 'person') = (${table.personId} is not null)`,
    ),
  ],
);

/** What each person wants to hear about. Notices about their own ride are always sent. */
export const notificationPreferences = pgTable("notification_preferences", {
  personId: uuid("person_id")
    .primaryKey()
    .references(() => people.id, { onDelete: "cascade" }),
  weeklyReminder: boolean("weekly_reminder").notNull().default(true),
  openRides: boolean("open_rides").notNull().default(true),
  /** When we last asked, so "Not now" can hide the question for four weeks. */
  askedAt: moment("asked_at"),
  updatedAt: updatedAt(),
});

/**
 * What people have already been told. Each notice is written here before it is
 * sent, so nobody gets it twice. Never holds the text. See lib/news.ts.
 */
export const notificationLog = pgTable(
  "notification_log",
  {
    id: id(),
    /** Empty for notices to the coordinator, and for "this ride was announced". */
    personId: uuid("person_id").references(() => people.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    uniqueKey: text("unique_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (table) => [
    index("notification_log_person_kind_idx").on(table.personId, table.kind, table.createdAt),
    index("notification_log_created_at_idx").on(table.createdAt),
  ],
);
