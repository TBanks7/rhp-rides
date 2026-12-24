/**
 * WhatsApp messages. The app writes them and a person taps Send, so buttons
 * say "WhatsApp" and never "Sent" (SPEC.md 9.5).
 */
import "server-only";
import { NotAllowedError, type Viewer } from "./auth";
import { getEnv } from "./env";
import { APP_NAME, CHURCH_NAME } from "./site";

/** Opens a WhatsApp chat with the message already typed. */
export function whatsappLink(phone: string, message: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
}

/**
 * A chat with the coordinator. Their number must never reach someone who has
 * not signed up, so this needs a viewer (18.3).
 */
export function coordinatorLink(viewer: Viewer, message: string): string {
  if (!viewer) throw new NotAllowedError();
  return whatsappLink(getEnv().COORDINATOR_WHATSAPP, message);
}

export const messages = {
  riderQuestion: (rider: string, day: string) =>
    `Hello, this is ${rider}. I have a question about my ride on ${day}.`,
  noRoom: (rider: string, day: string, headcount: number) =>
    `Hello, this is ${rider}. We are now ${headcount} people for the ride on ${day}, and my driver doesn't have room for everyone. Can you help?`,
  riderToDriver: (rider: string, driver: string, day: string) =>
    `Hi ${driver}, this is ${rider}, about our ride on ${day}.`,
  coordinatorToRider: (rider: string, day: string) =>
    `Hi ${rider}, this is the ride coordinator at ${CHURCH_NAME}, about your ride on ${day}.`,
  newDriver: (driver: string) =>
    `Hello, this is ${driver}. I've signed up to drive on ${APP_NAME}.`,
  driverQuestion: (driver: string) =>
    `Hello, this is ${driver}. I have a question about driving on ${APP_NAME}.`,
  approved: (driver: string, privateLink: string) =>
    `Hi ${driver}, you're approved to drive. Thank you! This is your private link, please don't share it: ${privateLink}`,
  newLink: (person: string, privateLink: string) =>
    `Hi ${person}, this is your private link for ${APP_NAME}. Please don't share it: ${privateLink}`,
  coordinatorToDriver: (driver: string, day: string) =>
    `Hi ${driver}, this is the ride coordinator at ${CHURCH_NAME}, about ${day}.`,
  offer: (driver: string, people: string, landmark: string | null, link: string) =>
    `Hi ${driver}, could you help with a ride on Sunday? ${people}${landmark ? ` near ${landmark}` : ""}. Accept or decline here: ${link}`,
  introduction: (rider: string, driver: string, time: string) =>
    `Hi ${rider}, I'm ${driver} from ${CHURCH_NAME}. I'll pick you up on Sunday around ${time}. I'll call before I leave.`,
  onMyWay: (rider: string) => `Hi ${rider}, I'm on my way.`,
  rideHome: (rider: string, driver: string) =>
    `Hi ${rider}, I'm ${driver} from ${CHURCH_NAME}. I'll drive you home after the service on Sunday.`,
  sundayCancelled: (rider: string, day: string) =>
    `Hi ${rider}, there are no church rides on ${day}, so your ride is cancelled. We're sorry for the change.`,
};
