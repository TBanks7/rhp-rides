/** A driver's page: signing up, saying yes for Sunday, taking rides and doing them. */
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { z } from "zod";
import { replyToOffer, sayNo, sayYes, signUpToDrive, takeOpenRide } from "@/actions/driver";
import { AskNotices } from "@/components/ask-notices";
import { AvailabilityForm } from "@/components/availability-form";
import { buttonClasses } from "@/components/button-styles";
import { Card } from "@/components/card";
import { ConfirmButton } from "@/components/confirm-button";
import { DriverForm } from "@/components/driver-form";
import { DriverRideCard } from "@/components/driver-ride";
import { Notice } from "@/components/notice";
import { OpenRides } from "@/components/open-rides";
import { RideFacts, rideTitle } from "@/components/ride-facts";
import { Seats } from "@/components/seats";
import { SubmitButton } from "@/components/submit-button";
import { UsedBefore } from "@/components/used-before";
import { getPerson, type PersonViewer } from "@/lib/auth";
import { formatDay, formatTime } from "@/lib/dates";
import { getAnswer, getDriverStatus, getDriverSunday, type DriverStatus } from "@/lib/drivers";
import { listLandmarks } from "@/lib/landmarks";
import { coordinatorLink, messages } from "@/lib/messages";
import { getNoticeSettings } from "@/lib/push";
import { getMyDetails } from "@/lib/rider";
import { DIRECTIONS, freeSeats } from "@/lib/rides";
import { DIRECTION_NAMES } from "@/lib/wording";

export const metadata: Metadata = { title: "Driving" };

export default async function DrivePage({ searchParams }: PageProps<"/drive">) {
  const viewer = await getPerson();
  const driver = viewer && (await getDriverStatus(viewer));

  if (!viewer || !driver || driver.status === "none") {
    const needsConsent = !viewer || !(await getMyDetails(viewer)).hasConsented;
    return (
      <>
        <h1 className="text-heading">Sign up to drive</h1>
        <p className="mt-2 mb-8 text-ink-soft">
          The coordinator checks every driver first. You only do this once.
        </p>
        <DriverForm
          action={signUpToDrive}
          landmarks={await listLandmarks()}
          isNewPerson={!viewer}
          needsConsent={needsConsent}
        />
        {!viewer && (
          <div className="mt-8 border-t border-line">
            <UsedBefore />
          </div>
        )}
      </>
    );
  }
  if (!driver.canDrive) {
    return <NotYet viewer={viewer} firstName={driver.firstName} status={driver.status} />;
  }
  const { answer, ride } = await searchParams;
  return (
    <DriverSundayPage
      viewer={viewer}
      firstName={driver.firstName}
      wantsForm={answer !== undefined}
      rideWanted={z.uuid().safeParse(ride).data}
    />
  );
}

/** Before the coordinator approves them. Says nothing about any ride, not even a count. */
function NotYet(props: { viewer: PersonViewer; firstName: string; status: DriverStatus }) {
  const { viewer, firstName, status } = props;
  const words = {
    pending: {
      title: `Thanks, ${firstName}`,
      text: "The coordinator will check your details. You only do this once.",
      label: "Tell the coordinator",
    },
    approved: {
      title: "You’re approved to drive",
      text: "The coordinator sent you a private link on WhatsApp. Open it on this phone to see the rides. You only need to do this once on each phone.",
      label: "I can’t find my link",
    },
    paused: {
      title: `Hi ${firstName}`,
      text: "You’re not driving for now. If that’s a surprise, speak to the coordinator.",
      label: "Contact the coordinator",
    },
    declined: {
      title: `Hi ${firstName}`,
      text: "The coordinator couldn’t approve you to drive. Speak to them if you have a question.",
      label: "Contact the coordinator",
    },
    none: { title: "", text: "", label: "" },
  }[status];
  const message =
    status === "pending" ? messages.newDriver(firstName) : messages.driverQuestion(firstName);
  return (
    <>
      <h1 className="text-heading">{words.title}</h1>
      <p className="mt-2 text-ink-soft">{words.text}</p>
      <div className="mt-8 grid gap-3">
        <a
          href={coordinatorLink(viewer, message)}
          target="_blank"
          rel="noreferrer"
          className={buttonClasses(status === "pending" ? "main" : "second")}
        >
          {words.label}
        </a>
        <Link href="/" className={buttonClasses("text")}>
          Go to the home page
        </Link>
      </div>
    </>
  );
}

type SundayProps = {
  viewer: PersonViewer;
  firstName: string;
  wantsForm: boolean;
  /** The ride they tapped before saying how many seats they have. */
  rideWanted?: string;
};

async function DriverSundayPage({ viewer, firstName, wantsForm, rideWanted }: SundayProps) {
  const page = await getDriverSunday(viewer);
  const { sunday, car, rides, offers, open, lost, taken, said } = page;
  const day = formatDay(sunday.date);

  if (sunday.isCancelled) {
    return (
      <>
        <h1 className="text-heading">{day}</h1>
        <p className="mt-2 text-ink-soft">There are no rides this Sunday.</p>
        {sunday.notice && <Notice className="mt-6">{sunday.notice}</Notice>}
      </>
    );
  }

  const isAsking = wantsForm || said === null;
  const usual = isAsking ? await getAnswer(viewer, viewer.personId) : null;
  const next = rides.find((ride) => ride.status !== "completed");
  const hasTwoTrips = car?.maxTrips === 2;
  const { mayAsk } = await getNoticeSettings(viewer);

  return (
    <>
      <h1 className="text-heading">{day}</h1>
      <p className="mt-2 text-ink-soft">Service at {formatTime(sunday.serviceTime)}.</p>
      {sunday.notice && <Notice className="mt-6">{sunday.notice}</Notice>}
      {lost.map((ride) => (
        <Notice key={ride.id} className="mt-6">
          {ride.landmarkName ? `A ride near ${ride.landmarkName}` : "One of your rides"}{" "}
          {ride.direction === "to_church" ? "to church" : "home"}{" "}
          {ride.isCancelled ? "was cancelled." : "went back to the coordinator."}
        </Notice>
      ))}

      {offers.length > 0 && (
        <Section title="Can you take this ride?">
          <p className="mt-2 text-ink-soft">The coordinator is asking you.</p>
          <ul className="mt-4 grid gap-4">
            {offers.map((ride) => (
              <li key={ride.requestId}>
                <Card title={rideTitle(ride)} headingLevel={3}>
                  <RideFacts ride={ride} />
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <Reply id={ride.requestId} answer="yes" />
                    <Reply id={ride.requestId} answer="no" />
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {usual && (
        <Section title={said === "yes" ? "Change your answer" : "Can you drive this Sunday?"}>
          {rideWanted && (
            <p className="mt-2 text-ink-soft">
              Tell us how many seats you have, then you can take the ride.
            </p>
          )}
          <div className="mt-6">
            <AvailabilityForm
              action={sayYes}
              answers={usual.answers}
              landmarks={await listLandmarks()}
              submitLabel={said === "yes" ? "Save changes" : "Yes, I can drive"}
              fields={rideWanted ? { ride: rideWanted } : {}}
            />
            {said === null ? (
              <form action={sayNo}>
                <SubmitButton look="text" busyLabel="Saving">
                  Not this week
                </SubmitButton>
              </form>
            ) : (
              <Link href="/drive" className={buttonClasses("text")}>
                Keep it as it was
              </Link>
            )}
          </div>
        </Section>
      )}

      {!isAsking && !car && (
        <Section title={`OK ${firstName}, not this week`}>
          <p className="mt-2 text-ink-soft">Changed your mind? Even one empty seat helps.</p>
          <Link href="/drive?answer=1" className={`${buttonClasses("second")} mt-6`}>
            I can drive this Sunday
          </Link>
        </Section>
      )}

      {!isAsking && car && (
        <>
          <Section title="You’re driving">
            <ul className="mt-4 divide-y divide-line rounded-card bg-surface px-5">
              {DIRECTIONS.flatMap((direction) =>
                freeSeats(
                  car,
                  // Offers hold their seats too, so they are drawn as taken.
                  taken.map((ride) => ({
                    ...ride,
                    tripNumber: ride.trip,
                    status: "confirmed" as const,
                  })),
                  direction,
                ).map(({ trip, free }) => (
                  <li key={`${direction}-${trip}`} className="py-4">
                    <p className="mb-1.5">
                      {DIRECTION_NAMES[direction]}
                      {hasTwoTrips && `, trip ${trip}`}
                    </p>
                    <Seats taken={car.seats - free} total={car.seats} />
                  </li>
                )),
              )}
            </ul>
            <Link href="/drive?answer=1" className={`${buttonClasses("text")} mt-2`}>
              Change seats or direction
            </Link>
          </Section>

          <Section title="Your rides">
            {rides.length === 0 && (
              <p className="mt-2 text-ink-soft">None yet. Take one from the list below.</p>
            )}
            {DIRECTIONS.map((direction) =>
              [1, 2].map((trip) => {
                const group = rides.filter(
                  (ride) => ride.direction === direction && ride.trip === trip,
                );
                if (group.length === 0) return null;
                return (
                  <div key={`${direction}-${trip}`} className="mt-6">
                    <h3 className="font-medium">
                      {DIRECTION_NAMES[direction]}
                      {hasTwoTrips && `, trip ${trip}`}
                    </h3>
                    <ul className="mt-3 grid gap-4">
                      {group.map((ride) => (
                        <li key={ride.legId}>
                          <DriverRideCard
                            ride={ride}
                            driverName={firstName}
                            isToday={page.isToday}
                            isNext={page.isToday && ride === next}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              }),
            )}
          </Section>
        </>
      )}

      <Section title="Rides you could take">
        <OpenRides rides={open} action={takeOpenRide} isDriving={car !== null} />
      </Section>

      <AskNotices
        question="Want to know when someone near you needs a ride?"
        detail="We can send a notification to this phone. You choose which kinds under My details."
        mayAsk={mayAsk}
        className="mt-10"
      />

      <div className="mt-10 grid gap-2 border-t border-line pt-6">
        {car && (
          <ConfirmButton
            label="I can’t make it this Sunday"
            title="Not driving this Sunday?"
            confirmLabel="Yes, I can’t make it"
            busyLabel="Saving"
            keepLabel="Keep my rides"
            action={sayNo}
          >
            {rides.some((ride) => ride.status === "confirmed")
              ? "All your rides go back, and we’ll look for other drivers. The coordinator will see it. You don’t need to say why."
              : "We won’t offer your seats to anyone."}
          </ConfirmButton>
        )}
        <a
          href={coordinatorLink(viewer, messages.driverQuestion(firstName))}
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-title">{title}</h2>
      {children}
    </section>
  );
}

function Reply({ id, answer }: { id: string; answer: "yes" | "no" }) {
  return (
    <form action={replyToOffer}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="answer" value={answer} />
      <SubmitButton look={answer === "yes" ? "main" : "second"} busyLabel="Saving">
        {answer === "yes" ? "Accept" : "I can’t"}
      </SubmitButton>
    </form>
  );
}
