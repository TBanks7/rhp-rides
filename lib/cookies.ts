/**
 * Names and settings of our two cookies. Kept apart from lib/auth.ts so that
 * proxy.ts can use them without loading the database.
 *
 * A phone can hold both: the coordinator may also need a ride.
 */
const isLive = process.env.NODE_ENV === "production";

// The __Host- prefix makes the browser refuse the cookie unless it is secure
// and from exactly this site. It needs HTTPS, so development uses plain names.
export const PEOPLE_COOKIE = isLive ? "__Host-rhp_people" : "rhp_people_dev";
export const COORDINATOR_COOKIE = isLive ? "__Host-rhp_coordinator" : "rhp_coordinator_dev";

const DAY = 24 * 60 * 60;
export const PERSON_SECONDS = 180 * DAY;
export const COORDINATOR_SECONDS = 12 * 60 * 60;

export const cookieSettings = (maxAge: number) =>
  ({
    // Scripts cannot read it, so an injected one could not steal it.
    httpOnly: true,
    secure: isLive,
    // Other sites cannot send it along with a hidden form.
    sameSite: "lax",
    path: "/",
    maxAge,
  }) as const;
