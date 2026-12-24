/** Home: this Sunday, and the one thing this person is likely here to do. */
import Link from "next/link";
import { sayNo } from "@/actions/driver";
import { repeatRide, skipSunday } from "@/actions/rider";
import { buttonClasses } from "@/components/button-styles";
import { LateNotice } from "@/components/late-notice";
import { LinkRow } from "@/components/link-row";
import { Notice } from "@/components/notice";
import { RideStatus } from "@/components/ride-status";
import { SubmitButton } from "@/components/submit-button";
import { UsedBefore } from "@/components/used-before";
import { getCoordinator, getPerson, rememberedPeople } from "@/lib/auth";
import { currentTime } from "@/lib/clock";
import { formatDay, formatTime, isPastCutoff } from "@/lib/dates";
import { getDriverSummary } from "@/lib/drivers";
import { getRiderHome } from "@/lib/rider";
import { openDirections } from "@/lib/rides";
import { CHURCH_NAME } from "@/lib/site";
import { getThisSunday, type Sunday } from "@/lib/sundays";
import { rideSummary } from "@/lib/wording";

export default async function HomePage() {
  const sunday = await getThisSunday();
  const viewer = await getPerson();
  const home = viewer && (await getRiderHome(viewer, sunday));
  const driver = viewer && (await getDriverSummary(viewer));
  const remembered = viewer ? [] : await rememberedPeople();
  const now = currentTime();
  const isOpen = openDirections(sunday, now).length > 0;
  const isLate = isPastCutoff(now, sunday.cutoffAt);

  return (
    <>
      <h1 className="text-heading">{formatDay(sunday.date)}</h1>
      <p className="mt-2 text-ink-soft">
        {sunday.isCancelled
          ? "There are no rides this Sunday."
          : `Service at ${formatTime(sunday.serviceTime)}, ${CHURCH_NAME}.`}
      </p>
      {sunday.notice && <Notice className="mt-6">{sunday.notice}</Notice>}

      {home && driver ? (
        <KnownPerson
          home={home}
          driver={driver}
          sunday={sunday}
          isOpen={isOpen}
          isLate={isLate}
        />
      ) : (
        <div className="mt-10 border-t border-line">
          {isOpen && (
            <LinkRow href="/ride" title="I need a ride" detail="To church, home, or both" />
          )}
          {!sunday.isCancelled && (
            <LinkRow href="/drive" title="I can drive" detail="Share your empty seats" />
          )}
          {remembered.length > 0 && (
            <LinkRow
              href="/switch"
              title="Choose your name"
              detail="This phone remembers you"
            />
          )}
          {/* Someone opening a new Home Screen icon most likely needs this. */}
          <div className="hidden [@media(display-mode:standalone)]:block">
            <LinkRow href="/code" title="Enter a code" detail="If you’ve used this before" />
          </div>
          <UsedBefore />
        </div>
      )}
      {(await getCoordinator()) && (
        <Link href="/board" className={`${buttonClasses("second")} mt-10`}>
          Open the board
        </Link>
      )}
      <p className="mt-12 text-small text-ink-soft">
        <Link
          href="/privacy"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          How we use your information
        </Link>
      </p>
    </>
  );
}

type Home = Awaited<ReturnType<typeof getRiderHome>>;
type DriverSummary = Awaited<ReturnType<typeof getDriverSummary>>;
type KnownPersonProps = {
  home: Home;
  driver: DriverSummary;
  sunday: Sunday;
  isOpen: boolean;
  isLate: boolean;
};

/** Riding, driving or both, with whichever they did last at the top. */
function KnownPerson({ home, driver, sunday, isOpen, isLate }: KnownPersonProps) {
  const drives = driver.status !== "none";
  // Someone who only drives gets one quiet line about riding, and the reverse.
  const rides = !drives || driver.hasRidden;
  const riding = rides && (
    <Riding
      key="riding"
      home={home}
      sunday={sunday}
      isOpen={isOpen}
      isLate={isLate}
      greet={!drives || driver.ridesFirst}
    />
  );
  const driving = drives && (
    <Driving
      key="driving"
      driver={driver}
      firstName={home.firstName}
      isCancelled={sunday.isCancelled}
      greet={!rides || !driver.ridesFirst}
    />
  );
  return (
    <div className="mt-10 grid gap-10">
      {driver.ridesFirst ? [riding, driving] : [driving, riding]}
      {!sunday.isCancelled && (!drives || (!rides && isOpen)) && (
        <div className="border-t border-line">
          {!drives && (
            <LinkRow href="/drive" title="I can drive" detail="Share your empty seats" />
          )}
          {!rides && isOpen && (
            <LinkRow href="/ride" title="I need a ride" detail="To church, home, or both" />
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-x-6 border-t border-line pt-2">
        <Link href="/me" className="inline-flex min-h-12 items-center text-ink-soft">
          My details
        </Link>
        <Link href="/switch" className="inline-flex min-h-12 items-center text-ink-soft">
          Not {home.firstName}?
        </Link>
      </div>
    </div>
  );
}

type RidingProps = Omit<KnownPersonProps, "driver"> & {
  /** Only the first of the two questions says hello. */
  greet: boolean;
};

/** The three buttons that let a regular rider finish in seconds. */
function Riding({ home, sunday, isOpen, isLate, greet }: RidingProps) {
  const { firstName, request, skipped, usual } = home;
  const hello = greet ? `Hi ${firstName}. ` : "";
  if (request) {
    return (
      <section>
        <h2 className="text-title">{greet ? `Hi ${firstName}` : "Your ride"}</h2>
        <div className="mt-4 grid gap-3">
          {request.legs.map((leg) => (
            <RideStatus key={leg.direction} leg={leg} request={request} />
          ))}
        </div>
        <Link href="/ride" className={`${buttonClasses(greet ? "main" : "second")} mt-8`}>
          See my ride
        </Link>
      </section>
    );
  }
  if (!isOpen) return greet && <h2 className="text-title">{hello}See you next time.</h2>;
  if (skipped) {
    return (
      <section>
        <h2 className="text-title">
          {greet ? `OK ${firstName}, not this week` : "No ride this week"}
        </h2>
        <p className="mt-2 text-ink-soft">Changed your mind? You can still ask.</p>
        <Link href="/ride" className={`${buttonClasses("second")} mt-8`}>
          I need a ride
        </Link>
      </section>
    );
  }
  return (
    <section>
      <h2 className="text-title">{hello}Need a ride this Sunday?</h2>
      {usual && <p className="mt-2 text-ink-soft">{rideSummary(usual)}</p>}
      {isLate && <LateNotice cutoffAt={sunday.cutoffAt} />}
      <div className="mt-8 grid gap-3">
        {usual ? (
          <>
            <form action={repeatRide}>
              <SubmitButton look={greet ? "main" : "second"} busyLabel="Requesting your ride">
                Yes, same as usual
              </SubmitButton>
            </form>
            <Link href="/ride" className={buttonClasses(greet ? "second" : "text")}>
              Change something
            </Link>
          </>
        ) : (
          <Link href="/ride" className={buttonClasses(greet ? "main" : "second")}>
            Yes, I need a ride
          </Link>
        )}
        <form action={skipSunday}>
          <SubmitButton look="text" busyLabel="Saving">
            {greet ? "Not this week" : "I don’t need a ride"}
          </SubmitButton>
        </form>
      </div>
    </section>
  );
}

type DrivingProps = {
  driver: DriverSummary;
  firstName: string;
  isCancelled: boolean;
  greet: boolean;
};

/** "Can you drive this Sunday?", or how that is going. */
function Driving({ driver, firstName, isCancelled, greet }: DrivingProps) {
  const { status, isLinked, answer, ridesTaken, offers } = driver;
  const hello = greet ? `Hi ${firstName}. ` : "";
  const look = greet ? "main" : "second";
  if (isCancelled) return greet && <h2 className="text-title">{hello}See you next time.</h2>;

  if (status !== "approved" || !isLinked) {
    const words =
      status === "pending"
        ? "The coordinator is checking your details."
        : status === "approved"
          ? "You’re approved to drive. Open your private link on this phone."
          : "You’re not driving for now.";
    return (
      <section>
        <h2 className="text-title">{greet ? `Hi ${firstName}` : "Driving"}</h2>
        <p className="mt-2 text-ink-soft">{words}</p>
        <Link href="/drive" className={`${buttonClasses("second")} mt-6`}>
          See more
        </Link>
      </section>
    );
  }
  if (answer === null) {
    return (
      <section>
        <h2 className="text-title">{hello}Can you drive this Sunday?</h2>
        {offers > 0 && <p className="mt-2">The coordinator is asking you to take a ride.</p>}
        <div className="mt-6 grid gap-3">
          <Link href="/drive" className={buttonClasses(look)}>
            Yes, I can drive
          </Link>
          <form action={sayNo}>
            <SubmitButton look="text" busyLabel="Saving">
              {greet ? "Not this week" : "I can’t drive this week"}
            </SubmitButton>
          </form>
        </div>
      </section>
    );
  }
  return (
    <section>
      <h2 className="text-title">
        {answer === "no"
          ? greet
            ? `OK ${firstName}, not driving this week`
            : "Not driving this week"
          : `${hello}You’re driving this Sunday`}
      </h2>
      {answer === "yes" && (
        <p className="mt-2 text-ink-soft">
          {ridesTaken === 0
            ? "You haven’t taken any rides yet."
            : `You have ${ridesTaken} ${ridesTaken === 1 ? "ride" : "rides"}.`}
        </p>
      )}
      {offers > 0 && <p className="mt-1">The coordinator is asking you to take a ride.</p>}
      <Link
        href="/drive"
        className={`${buttonClasses(answer === "yes" ? look : "second")} mt-6`}
      >
        {answer === "yes" ? "See my rides" : "I can drive after all"}
      </Link>
    </section>
  );
}
