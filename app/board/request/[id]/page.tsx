/** One request in full. The only page that shows the coordinator a rider's phone and address. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import {
  cancelRide,
  changeRide,
  chooseDriver,
  openRide,
  removeDriver,
} from "@/actions/coordinator";
import { BoardFrame } from "@/components/board-frame";
import { buttonClasses } from "@/components/button-styles";
import { Card } from "@/components/card";
import { ChooseDriver } from "@/components/choose-driver";
import { ConfirmButton } from "@/components/confirm-button";
import { RequestForm } from "@/components/request-form";
import { SubmitButton } from "@/components/submit-button";
import { getCoordinator } from "@/lib/auth";
import { findDrivers, getRequest } from "@/lib/board";
import { currentTime } from "@/lib/clock";
import { formatDay, formatTime } from "@/lib/dates";
import { listLandmarks } from "@/lib/landmarks";
import { appAddress } from "@/lib/links";
import { messages, whatsappLink } from "@/lib/messages";
import { canMove, readyTimes, type Direction } from "@/lib/rides";
import { getThisSunday } from "@/lib/sundays";
import { DIRECTION_NAMES, listText, peopleText, STATUS_NAMES } from "@/lib/wording";

export const metadata: Metadata = { title: "Request" };

const CAR_SEATS = {
  none: "Not needed",
  bringing: "They will bring one",
  needed: "They need one",
};

const DISTANCES = {
  same: "Starts from the same place",
  near: "Same part of town",
  elsewhere: "Starts elsewhere",
};

export default async function RequestPage({
  params,
  searchParams,
}: PageProps<"/board/request/[id]">) {
  const viewer = await getCoordinator();
  if (!viewer) redirect("/board/login");
  const id = z.uuid().safeParse((await params).id);
  const request = id.success ? await getRequest(viewer, id.data) : null;
  if (!request) notFound();

  const sunday = await getThisSunday();
  const hasStarted = request.legs.some((leg) =>
    ["picked_up", "completed"].includes(leg.status),
  );
  const canChange =
    request.sundayDate === sunday.date &&
    !request.isCancelled &&
    !sunday.isCancelled &&
    !hasStarted;
  const day = formatDay(request.sundayDate);

  if ((await searchParams).change !== undefined && canChange) {
    const times = readyTimes(sunday, currentTime());
    if (request.readyFrom && !times.includes(request.readyFrom))
      times.unshift(request.readyFrom);
    return (
      <BoardFrame title={`Change ${request.firstName}’s request`} detail={day} isNarrow>
        <div className="mt-8">
          <RequestForm
            action={changeRide}
            landmarks={await listLandmarks()}
            day="This Sunday"
            readyTimes={times}
            answers={request.answers}
            isNewPerson={false}
            forSomeoneElse
            submitLabel="Save changes"
            busyLabel="Saving"
            fields={{ requestId: request.id }}
          />
          <Link
            href={`/board/request/${request.id}`}
            className={`${buttonClasses("text")} mt-2`}
          >
            Keep it as it was
          </Link>
        </div>
      </BoardFrame>
    );
  }

  const facts: [label: string, value: string][] = [
    ["People", peopleText(request.headcount)],
    ["Adult travelling", request.adultTravelling ? "Yes" : "No"],
    ...(request.readyFrom
      ? [["Ready from", formatTime(request.readyFrom)] as [string, string]]
      : []),
    ["Nearest place", request.landmarkName ?? "Not sure. Use Change to choose one."],
    ["Address", request.fullAddress || "Erased"],
    ["Phone", request.shownPhone || "Erased"],
    ["Child car seat", CAR_SEATS[request.answers.carSeat]],
    ...(request.answers.note ? [["Note", request.answers.note] as [string, string]] : []),
    ["Asked by", request.addedByCoordinator ? "Added by the coordinator" : "The rider"],
  ];
  const waiting = request.legs
    .filter((leg) => leg.status === "open" || leg.status === "held")
    .map((leg) => leg.direction);
  const drivers = canChange ? await findDrivers(viewer, request.id) : [];
  const driveAddress = `${await appAddress()}/drive`;
  const cancellable = request.legs.filter((leg) => canMove(leg.status, "cancelled"));

  return (
    <BoardFrame title={request.name} detail={day} isNarrow>
      {request.samePhoneAs.length > 0 && (
        <p className="mt-2 text-ink-soft">
          Same phone as {listText(request.samePhoneAs)}. They may be family, or the same person
          twice.
        </p>
      )}
      {request.phone && (
        <div className="mt-6 grid grid-cols-2 gap-3">
          <a href={`tel:${request.phone}`} className={buttonClasses("second")}>
            Call
          </a>
          <a
            href={whatsappLink(
              request.phone,
              messages.coordinatorToRider(request.firstName, day),
            )}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses("second")}
          >
            WhatsApp
          </a>
        </div>
      )}

      <Card title={request.isCancelled ? "Cancelled" : "Rides"} className="mt-6">
        {request.isCancelled && <p>This request was cancelled.</p>}
        <ul className="divide-y divide-line">
          {request.legs.map((leg) => (
            <li key={leg.direction} className="py-4 first:pt-0 last:pb-0">
              <p>
                {DIRECTION_NAMES[leg.direction]}: {STATUS_NAMES[leg.status]}
                {leg.driverName && `, ${leg.driverName}`}
              </p>
              {leg.driverBackedOut && <p className="text-ink-soft">Their driver backed out.</p>}
              {leg.declinedBy && (
                <p className="text-ink-soft">{leg.declinedBy} can’t take this ride.</p>
              )}
              {leg.hadDriver && (
                <p className="text-ink-soft">
                  {leg.hadDriver} had this ride before the change, so please let them know.
                </p>
              )}
              {canChange && leg.driverName && (
                <div className="mt-3 grid gap-2">
                  {leg.status === "offered" && request.driverPhones[leg.direction] && (
                    <a
                      href={whatsappLink(
                        request.driverPhones[leg.direction] ?? "",
                        messages.offer(
                          leg.driverName,
                          peopleText(request.headcount),
                          request.landmarkName,
                          driveAddress,
                        ),
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonClasses("second")}
                    >
                      Ask {leg.driverName} on WhatsApp
                    </a>
                  )}
                  <RemoveDriver
                    requestId={request.id}
                    direction={leg.direction}
                    driverName={leg.driverName}
                    isOffer={leg.status === "offered"}
                    adultTravelling={request.adultTravelling}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
        {request.adultTravelling && request.legs.some((leg) => leg.status === "held") && (
          <form action={openRide} className="mt-4">
            <input type="hidden" name="id" value={request.id} />
            <SubmitButton busyLabel="Opening">Open to drivers</SubmitButton>
          </form>
        )}
      </Card>

      {canChange && waiting.length > 0 && (
        <section className="mt-8">
          <h2 className="text-title">Choose a driver</h2>
          {!request.adultTravelling && (
            <p className="mt-2 text-ink-soft">
              No adult is travelling, so drivers don’t see this ride. Choose someone and ask
              them.
            </p>
          )}
          <div className="mt-4">
            {drivers.length > 0 ? (
              <ChooseDriver
                // Starts fresh when a different way needs a driver.
                key={waiting.join()}
                action={chooseDriver}
                requestId={request.id}
                waiting={waiting}
                drivers={drivers.map((driver) => ({
                  id: driver.id,
                  name: driver.name,
                  detail: [
                    DISTANCES[driver.distance],
                    driver.fits.length < waiting.length &&
                      `${DIRECTION_NAMES[driver.fits[0] ?? "to_church"].toLowerCase()} only`,
                  ]
                    .filter(Boolean)
                    .join(", "),
                }))}
              />
            ) : (
              <p className="text-ink-soft">
                No available driver has room for {peopleText(request.headcount)}. If a driver
                tells you they can come, add their answer under People.
              </p>
            )}
          </div>
        </section>
      )}

      <dl className="mt-6 divide-y divide-line border-y border-line">
        {facts.map(([label, value]) => (
          <div key={label} className="py-3">
            <dt className="text-small text-ink-soft">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-8 grid gap-3">
        {canChange && (
          <Link
            href={`/board/request/${request.id}?change=1`}
            className={buttonClasses("second")}
          >
            Change
          </Link>
        )}
        {canChange && cancellable.length > 0 && (
          <ConfirmButton
            label="Cancel this request"
            title={`Cancel ${request.firstName}’s request?`}
            confirmLabel="Yes, cancel it"
            busyLabel="Cancelling"
            keepLabel="Keep it"
            action={cancelRide}
            fields={{ id: request.id, which: "all" }}
          >
            The app does not tell them, so please call or message them too.
          </ConfirmButton>
        )}
      </div>
    </BoardFrame>
  );
}

type RemoveDriverProps = {
  requestId: string;
  direction: Direction;
  driverName: string;
  isOffer: boolean;
  adultTravelling: boolean;
};

function RemoveDriver(props: RemoveDriverProps) {
  const { requestId, direction, driverName, isOffer, adultTravelling } = props;
  const goesTo = adultTravelling
    ? "The ride goes back to the list all drivers see."
    : "The ride comes back to you.";
  return (
    <ConfirmButton
      label={isOffer ? "Withdraw the offer" : `Take ${driverName} off this ride`}
      look="text"
      title={isOffer ? "Withdraw this offer?" : `Take ${driverName} off this ride?`}
      confirmLabel={isOffer ? "Yes, withdraw it" : `Yes, take ${driverName} off`}
      busyLabel="Saving"
      keepLabel="Leave it"
      action={removeDriver}
      fields={{ id: requestId, direction }}
    >
      {goesTo} {!isOffer && `The app does not tell ${driverName}, so please message them.`}
    </ConfirmButton>
  );
}
