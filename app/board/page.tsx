/**
 * The coordinator's board: "What still needs me?", answered at the top.
 * Phase 4 adds scored suggestions and the full list of things to do.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { openRide } from "@/actions/coordinator";
import { BoardFrame } from "@/components/board-frame";
import { BoardList } from "@/components/board-list";
import { buttonClasses } from "@/components/button-styles";
import { CarCard } from "@/components/car-card";
import { Card } from "@/components/card";
import { Notice } from "@/components/notice";
import { NoticeSwitch } from "@/components/notice-switch";
import { RefreshBoard } from "@/components/refresh-board";
import { SubmitButton } from "@/components/submit-button";
import { getCoordinator } from "@/lib/auth";
import { getBoard, getCars, type BoardRequest } from "@/lib/board";
import { formatDay, formatTime } from "@/lib/dates";
import { messages, whatsappLink } from "@/lib/messages";
import { countNewDrivers } from "@/lib/people";
import type { LegStatus } from "@/lib/rides";
import { getSundayForBoard, peopleToTell } from "@/lib/sundays";
import { DIRECTION_NAMES, listText, peopleText } from "@/lib/wording";

export const metadata: Metadata = { title: "Board" };

export default async function BoardPage({ searchParams }: PageProps<"/board">) {
  const viewer = await getCoordinator();
  if (!viewer) redirect("/board/login");
  const { sunday: asked } = await searchParams;
  const found = await getSundayForBoard(viewer, typeof asked === "string" ? asked : undefined);
  if (!found) notFound();
  const { sunday, previous, next } = found;
  const [requests, { cars, notAnswered, balance }, newDrivers] = await Promise.all([
    getBoard(viewer, sunday),
    getCars(viewer, sunday),
    countNewDrivers(viewer),
  ]);
  const day = formatDay(sunday.date);
  const toTell = sunday.isCancelled ? await peopleToTell(viewer, sunday.id) : [];

  const ridesIn = (...statuses: LegStatus[]) =>
    requests.flatMap((request) => request.legs).filter((leg) => statuses.includes(leg.status))
      .length;
  const needsYou = findNeeds(requests);

  return (
    <BoardFrame
      title={day}
      detail={
        sunday.isCancelled
          ? "No rides this Sunday"
          : `Service at ${formatTime(sunday.serviceTime)}`
      }
    >
      <nav aria-label="Sundays" className="mt-2 flex flex-wrap gap-x-6">
        {previous && <SundayLink date={previous} label="Earlier Sunday" />}
        {next && <SundayLink date={next} label="Next Sunday" />}
      </nav>
      {sunday.notice && <Notice className="mt-4">{sunday.notice}</Notice>}
      <RefreshBoard key={sunday.id} loadedAt={loadedAt()} />
      <div className="mt-4 max-w-md">
        <NoticeSwitch
          who="coordinator"
          label="Want to know when something needs you?"
          detail="Turn on notifications for this device"
          onlyWhenOff
        />
      </div>

      {sunday.isCancelled ? (
        <section className="mt-8">
          <h2 className="text-title">People to tell</h2>
          {toTell.length === 0 && (
            <p className="mt-2 text-ink-soft">Nobody had asked for a ride.</p>
          )}
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {toTell.map((person) => (
              <li key={person.requestId}>
                <Card title={person.name} headingLevel={3}>
                  <div className="grid grid-cols-2 gap-3">
                    <a href={`tel:${person.phone}`} className={buttonClasses("second")}>
                      Call
                    </a>
                    <a
                      href={whatsappLink(
                        person.phone,
                        messages.sundayCancelled(person.name.split(" ")[0] ?? "", day),
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonClasses("second")}
                    >
                      WhatsApp
                    </a>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-3 divide-x divide-line rounded-card bg-surface py-5 text-center">
            <Total label="Need a driver" value={ridesIn("open", "held")} />
            <Total label="Waiting for a reply" value={ridesIn("offered")} />
            <Total label="Confirmed" value={ridesIn("confirmed", "picked_up", "completed")} />
          </dl>
          <p className="mt-2 text-small text-ink-soft">Each direction counts as one ride.</p>
          <ul className="mt-4 grid gap-1">
            {balance.map(({ direction, seats, people }) => (
              <li key={direction}>
                {DIRECTION_NAMES[direction]}: {seatsText(seats)} for {peopleText(people)}
              </li>
            ))}
          </ul>

          <div className="mt-10 grid items-start gap-x-10 gap-y-10 md:grid-cols-[2fr_3fr]">
            <section>
              <h2 className="text-title">Needs you</h2>
              {needsYou.length === 0 && newDrivers === 0 && (
                <p className="mt-2 text-ink-soft">Nothing right now.</p>
              )}
              <ul className="mt-4 grid gap-4">
                {needsYou.map(({ request, reason, canOpen, tell }) => (
                  <li key={request.id}>
                    <Card title={request.name} headingLevel={3}>
                      <p>{reason}</p>
                      {tell && (
                        <p>{tell} had this ride before the change, so please let them know.</p>
                      )}
                      <p className="text-ink-soft">
                        {peopleText(request.headcount)}
                        {request.landmarkName && `, near ${request.landmarkName}`}
                      </p>
                      <div className="mt-4 grid gap-2">
                        {canOpen && (
                          <form action={openRide}>
                            <input type="hidden" name="id" value={request.id} />
                            <SubmitButton look="second" busyLabel="Opening">
                              Open to drivers
                            </SubmitButton>
                          </form>
                        )}
                        <Link
                          href={`/board/request/${request.id}`}
                          className={buttonClasses(canOpen ? "text" : "second")}
                        >
                          Choose a driver
                        </Link>
                      </div>
                    </Card>
                  </li>
                ))}
                {newDrivers > 0 && (
                  <li>
                    <Card title="New drivers" headingLevel={3}>
                      <p>
                        {newDrivers === 1
                          ? "1 person has signed up to drive."
                          : `${newDrivers} people have signed up to drive.`}
                      </p>
                      <Link href="/board/people" className={`${buttonClasses("second")} mt-4`}>
                        Check and approve
                      </Link>
                    </Card>
                  </li>
                )}
              </ul>
            </section>
            <section>
              <h2 className="text-title">Everyone</h2>
              {requests.length === 0 ? (
                <p className="mt-2 text-ink-soft">No requests yet.</p>
              ) : (
                <BoardList requests={requests} />
              )}
            </section>
          </div>

          <section className="mt-12">
            <h2 className="text-title">Cars</h2>
            {cars.length === 0 && (
              <p className="mt-2 text-ink-soft">Nobody has said they can drive yet.</p>
            )}
            <ul className="mt-4 grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
              {cars.map((car) => (
                <li key={car.driverId}>
                  <CarCard car={car} day={day} />
                </li>
              ))}
            </ul>
            {notAnswered.length > 0 && (
              <>
                <h3 className="mt-8 font-medium">Drivers who haven&rsquo;t answered</h3>
                <ul className="mt-2 divide-y divide-line border-y border-line">
                  {notAnswered.map((driver) => (
                    <li key={driver.id}>
                      <Link
                        href={`/board/people/${driver.id}`}
                        className="flex min-h-12 items-center py-3"
                      >
                        {driver.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      )}
    </BoardFrame>
  );
}

/** Real time, not the pretend test clock, because the browser compares it with its own. */
const loadedAt = () => Date.now();

const seatsText = (seats: number) => `${seats} ${seats === 1 ? "seat" : "seats"}`;

function SundayLink({ date, label }: { date: string; label: string }) {
  return (
    <Link
      href={`/board?sunday=${date}`}
      className="inline-flex min-h-12 items-center underline underline-offset-4"
    >
      {label}
    </Link>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse justify-end px-2">
      <dt className="text-small text-ink-soft">{label}</dt>
      <dd className="text-heading font-medium">{value}</dd>
    </div>
  );
}

/** What only the coordinator can settle, most urgent first (SPEC.md 6.6). */
function findNeeds(requests: BoardRequest[]) {
  const needs = requests.flatMap((request) => {
    const { legs, adultTravelling } = request;
    const isHeld = legs.some((leg) => leg.status === "held");
    // Without an adult, the coordinator picks the driver instead (18.7).
    const canOpen = isHeld && adultTravelling;
    const names = (all: (string | null)[]) => [...new Set(all.filter((name) => name !== null))];
    const declined = names(legs.map((leg) => leg.declinedBy));
    const tell = listText(names(legs.map((leg) => leg.hadDriver)));
    const need = (urgency: number, reason: string) => [
      { request, reason, urgency, canOpen, tell },
    ];

    if (legs.some((leg) => leg.driverBackedOut)) return need(1, "Their driver backed out");
    if (declined.length > 0) return need(2, `${listText(declined)} can’t take this ride`);
    if (!isHeld) return [];
    if (!adultTravelling) return need(4, "No adult is travelling");
    return need(3, request.isLate ? "Asked after the cutoff" : "Waiting for you to check it");
  });
  return needs.sort((a, b) => a.urgency - b.urgency);
}
