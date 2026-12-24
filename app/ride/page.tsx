/** A rider's page: the form if they have not asked yet, or how their ride is going. */
import type { Metadata } from "next";
import Link from "next/link";
import { cancelMyRide, changeMyRide, requestRide, tellDriverReady } from "@/actions/rider";
import { AskNotices } from "@/components/ask-notices";
import { buttonClasses } from "@/components/button-styles";
import { Card } from "@/components/card";
import { ConfirmButton } from "@/components/confirm-button";
import { LateNotice } from "@/components/late-notice";
import { Notice } from "@/components/notice";
import { RequestForm } from "@/components/request-form";
import { describeLeg } from "@/components/ride-status";
import { Status } from "@/components/status";
import { SubmitButton } from "@/components/submit-button";
import { getPerson, type PersonViewer } from "@/lib/auth";
import { currentTime } from "@/lib/clock";
import { formatDay, formatTime, isPastCutoff } from "@/lib/dates";
import { listLandmarks } from "@/lib/landmarks";
import { isToday } from "@/lib/matching";
import { coordinatorLink, messages, whatsappLink } from "@/lib/messages";
import { getNoticeSettings } from "@/lib/push";
import {
  answersOf,
  getMyDetails,
  getMyRequest,
  usualAnswers,
  type RiderRequest,
} from "@/lib/rider";
import { canMove, openDirections, readyTimes } from "@/lib/rides";
import { getThisSunday, type Sunday } from "@/lib/sundays";
import { DIRECTION_NAMES, peopleText } from "@/lib/wording";

export const metadata: Metadata = { title: "My ride" };

export default async function RidePage({ searchParams }: PageProps<"/ride">) {
  const sunday = await getThisSunday();
  const viewer = await getPerson();
  const request = viewer && (await getMyRequest(viewer, sunday));
  const wantsForm = (await searchParams).change !== undefined;
  const now = currentTime();
  const day = formatDay(sunday.date);

  if (viewer && request && !(wantsForm && !request.hasStarted)) {
    return <MyRide viewer={viewer} request={request} sunday={sunday} />;
  }
  if (openDirections(sunday, now).length === 0) {
    return (
      <>
        <h1 className="text-heading">{day}</h1>
        <p className="mt-2 text-ink-soft">
          {sunday.isCancelled
            ? "There are no rides this Sunday."
            : "Rides for today are closed."}
        </p>
        {sunday.notice && <Notice className="mt-6">{sunday.notice}</Notice>}
        <Link href="/" className={`${buttonClasses("second")} mt-8`}>
          Go to the home page
        </Link>
      </>
    );
  }

  const isChanging = Boolean(request && !request.isCancelled);
  const answers =
    viewer && isChanging && request
      ? await answersOf(viewer, request.id)
      : viewer
        ? (await usualAnswers(viewer, viewer.personId)).answers
        : {};
  const times = readyTimes(sunday, now);
  // A time they already have stays possible, even if the window has moved.
  const current = isChanging ? request?.readyFrom : null;
  if (current && !times.includes(current)) times.unshift(current);
  const hasConsented = viewer ? (await getMyDetails(viewer)).hasConsented : false;

  return (
    <>
      <h1 className="text-heading">{isChanging ? "Change my ride" : "Ask for a ride"}</h1>
      <p className="mt-2 mb-8 text-ink-soft">
        {day}. Service at {formatTime(sunday.serviceTime)}.
      </p>
      {isPastCutoff(now, sunday.cutoffAt) && !isChanging && (
        <div className="mb-8">
          <LateNotice cutoffAt={sunday.cutoffAt} />
        </div>
      )}
      <RequestForm
        action={isChanging ? changeMyRide : requestRide}
        landmarks={await listLandmarks()}
        day="This Sunday"
        readyTimes={times}
        answers={answers ?? {}}
        isNewPerson={!viewer}
        promise={hasConsented ? undefined : "consent"}
        submitLabel={isChanging ? "Save changes" : "Request my ride"}
        busyLabel={isChanging ? "Saving" : "Requesting your ride"}
      />
      {isChanging && (
        <Link href="/ride" className={`${buttonClasses("text")} mt-2`}>
          Keep it as it was
        </Link>
      )}
    </>
  );
}

type MyRideProps = { viewer: PersonViewer; request: RiderRequest; sunday: Sunday };

async function MyRide({ viewer, request, sunday }: MyRideProps) {
  const day = formatDay(sunday.date);
  const { firstName } = await getMyDetails(viewer);
  const { mayAsk } = await getNoticeSettings(viewer);
  const today = isToday(sunday.date);
  const canAskAgain = openDirections(sunday, currentTime()).length > 0;
  // The next ride gets the main button, so there is only one on the page.
  const nextLeg = request.legs.find((leg) => leg.status === "confirmed" && !leg.isReady);
  const cancellable = request.legs.filter((leg) => canMove(leg.status, "cancelled"));

  return (
    <>
      <h1 className="text-heading">{day}</h1>
      <p className="mt-2 text-ink-soft">
        {sunday.isCancelled
          ? "There are no rides this Sunday."
          : `${peopleText(request.headcount)}. Service at ${formatTime(sunday.serviceTime)}.`}
      </p>
      {sunday.notice && <Notice className="mt-6">{sunday.notice}</Notice>}

      <div className="mt-8 grid gap-4">
        {request.legs.map((leg) => {
          const { kind, heading, detail } = describeLeg(leg, request);
          return (
            <Card key={leg.direction} title={DIRECTION_NAMES[leg.direction]}>
              <Status kind={kind}>
                {heading}
                {detail && <span className="mt-1 block text-ink-soft">{detail}</span>}
              </Status>
              {leg.driver && (
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <a href={`tel:${leg.driver.phone}`} className={buttonClasses("second")}>
                    Call
                  </a>
                  <a
                    href={whatsappLink(
                      leg.driver.phone,
                      messages.riderToDriver(firstName, leg.driver.firstName, day),
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonClasses("second")}
                  >
                    WhatsApp
                  </a>
                </div>
              )}
              {today && leg.status === "confirmed" && (
                <div className="mt-3">
                  {leg.isReady ? (
                    <Status kind="confirmed">You’ve said you’re ready</Status>
                  ) : (
                    <form action={tellDriverReady}>
                      <input type="hidden" name="direction" value={leg.direction} />
                      <SubmitButton
                        look={leg === nextLeg ? "main" : "second"}
                        busyLabel="Saving"
                      >
                        I’m ready
                      </SubmitButton>
                    </form>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <AskNotices
        question="Want to know when you have a driver?"
        detail="We can send a notification to this phone. It never shows your address or number."
        mayAsk={mayAsk && !request.isCancelled}
        className="mt-4"
      />

      <div className="mt-8 grid gap-3">
        {request.isCancelled ? (
          canAskAgain && (
            <>
              <p className="text-ink-soft">Changed your mind?</p>
              <Link href="/ride?change=1" className={buttonClasses("main")}>
                Request again
              </Link>
            </>
          )
        ) : (
          <>
            {!request.hasStarted && (
              <Link href="/ride?change=1" className={buttonClasses("second")}>
                Change
              </Link>
            )}
            {cancellable.length > 0 && (
              <ConfirmButton
                label="Cancel my ride"
                title="Cancel your ride?"
                confirmLabel="Yes, cancel my ride"
                busyLabel="Cancelling"
                keepLabel="Keep my ride"
                action={cancelMyRide}
                fields={{ which: "all" }}
              >
                {request.legs.some((leg) => leg.driver)
                  ? "Your driver will no longer come for you."
                  : "We’ll stop looking for a driver."}
              </ConfirmButton>
            )}
          </>
        )}
        <a
          href={coordinatorLink(viewer, messages.riderQuestion(firstName, day))}
          target="_blank"
          rel="noreferrer"
          className={buttonClasses("text")}
        >
          Contact the coordinator
        </a>
      </div>
    </>
  );
}
