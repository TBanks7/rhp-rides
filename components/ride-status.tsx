/** Where a rider's own ride stands, in friendly words (SPEC.md 6.3). */
import { formatTime } from "@/lib/dates";
import type { RiderLeg, RiderRequest } from "@/lib/rider";
import { hasRideLeft } from "@/lib/rides";
import { DIRECTION_NAMES } from "@/lib/wording";
import { Status, type StatusKind } from "./status";

/** The heading, colour and next step for one ride of a request. */
export function describeLeg(
  leg: RiderLeg,
  { legs, readyFrom }: Pick<RiderRequest, "legs" | "readyFrom">,
): { kind: StatusKind; heading: string; detail?: string } {
  const isHome = leg.direction === "from_church";
  const driver = leg.driver?.firstName ?? "Your driver";
  switch (leg.status) {
    case "held":
      if (leg.driverBackedOut) return FINDING_ANOTHER;
      return {
        kind: "waiting",
        heading: "We have your request",
        detail: "The coordinator will contact you.",
      };
    case "open":
      return leg.driverBackedOut ? FINDING_ANOTHER : FINDING;
    // Same words as "open". Never hint at a driver who has not agreed.
    case "offered":
      return FINDING;
    case "confirmed":
      if (leg.isDriverComing) {
        return { kind: "moving", heading: `${driver} is on the way` };
      }
      return {
        kind: "confirmed",
        heading: isHome ? `${driver} is driving you home` : `${driver} is picking you up`,
        detail: isHome
          ? `Find ${driver} after the service.`
          : `Be ready${readyFrom ? ` from ${formatTime(readyFrom)}` : ""}. ${driver} will call before coming.`,
      };
    case "picked_up":
      return { kind: "moving", heading: "You’re on your way" };
    case "completed":
      return {
        kind: "confirmed",
        // Not goodbye yet, if they still have a ride home.
        heading: hasRideLeft(legs.map(({ status }) => status))
          ? "You’ve arrived"
          : "See you next Sunday",
      };
    case "cancelled":
      return { kind: "ended", heading: "Ride cancelled" };
  }
}

const FINDING = {
  kind: "waiting",
  heading: "Finding you a driver",
  detail: "Most rides are confirmed by Saturday night.",
} as const;

const FINDING_ANOTHER = {
  kind: "problem",
  heading: "We’re finding you another driver",
  detail: "The coordinator has been told.",
} as const;

/** One line for the home page. */
export function RideStatus({ leg, request }: { leg: RiderLeg; request: RiderRequest }) {
  const { kind, heading } = describeLeg(leg, request);
  return (
    <Status kind={kind}>
      {heading}
      <span className="block text-small text-ink-soft">{DIRECTION_NAMES[leg.direction]}</span>
    </Status>
  );
}
