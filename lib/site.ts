/**
 * Public names used around the app. Safe to use in browser code.
 *
 * "RHP Rides" is a working name, so it is set in one place
 * (NEXT_PUBLIC_APP_NAME) and read from here everywhere else.
 */
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "RHP Rides";
export const CHURCH_NAME = "RCCG Restoration House Parish";
/**
 * The page colour, for the parts of a phone's screen that the browser draws and
 * CSS cannot reach. A test checks that it matches app/globals.css.
 */
export const CANVAS_COLOUR = "#f6f6f4";
