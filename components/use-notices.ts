"use client";

/**
 * Turning notifications on and off in this browser.
 *
 * Two places have to agree: the browser, which asks the person and gives out a
 * push address, and our database, which remembers whose address it is. A family
 * sharing a phone has one address between them, so turning off only makes our
 * database forget this person.
 */
import { useEffect, useState } from "react";
import {
  renewNotices,
  turnOffNotices,
  turnOnNotices,
  type NoticesFor,
} from "@/actions/notices";

export type NoticeState =
  | "checking"
  /** An iPhone only allows notifications from the Home Screen icon. */
  | "needs-home-screen"
  | "unsupported"
  | "blocked"
  | "off"
  | "on";

/** iPads say they are a Mac, but no Mac has a touch screen. */
const isAppleTouch = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

const isOnHomeScreen = () => window.matchMedia("(display-mode: standalone)").matches;

/** Also fetches a newer version of the script, if there is one. */
const startWorker = () =>
  navigator.serviceWorker.register(new URL("../lib/service-worker.js", import.meta.url), {
    scope: "/",
    updateViaCache: "none",
  });

async function readState(who: NoticesFor): Promise<NoticeState> {
  if (isAppleTouch() && !isOnHomeScreen()) return "needs-home-screen";
  const isSupported =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!isSupported) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission === "default") return "off";
  const registration = await startWorker();
  const subscription = await registration.pushManager.getSubscription();
  // Browsers sometimes change the address, so ours is brought up to date here.
  const isOn = subscription && (await renewNotices(who, subscription.toJSON()));
  return isOn ? "on" : "off";
}

/** Our public key as the bytes that browsers expect. */
function publicKey() {
  const text = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
  const characters = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(characters, (character) => character.charCodeAt(0));
}

async function turnOn(who: NoticesFor): Promise<NoticeState> {
  // First, because an iPhone only shows its question straight after a tap.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  await startWorker();
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscription = await pushManager.subscribe({
    // A promise to always show something, which every browser asks for.
    userVisibleOnly: true,
    applicationServerKey: publicKey(),
  });
  if (!(await turnOnNotices(who, subscription.toJSON()))) throw new Error("Not saved");
  return "on";
}

export function useNotices(who: NoticesFor) {
  const [state, setState] = useState<NoticeState>("checking");
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    readState(who)
      .catch((): NoticeState => "off")
      .then((found) => isCurrent && setState(found));
    return () => {
      isCurrent = false;
    };
  }, [who]);

  async function change(next: () => Promise<NoticeState>) {
    setIsBusy(true);
    setHasFailed(false);
    try {
      setState(await next());
    } catch {
      setHasFailed(true);
    }
    setIsBusy(false);
  }

  return {
    state,
    isBusy,
    hasFailed,
    turnOn: () => change(() => turnOn(who)),
    turnOff: () =>
      change(async () => {
        await turnOffNotices(who);
        return "off";
      }),
  };
}
