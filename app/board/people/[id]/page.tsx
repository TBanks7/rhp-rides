/** One person: approving or pausing them, their private link, and their details. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import {
  answerForDriver,
  answerNoForDriver,
  approveDriver,
  changeDriverStatus,
  changePerson,
  replaceLink,
} from "@/actions/coordinator";
import { AvailabilityForm } from "@/components/availability-form";
import { BoardFrame } from "@/components/board-frame";
import { buttonClasses } from "@/components/button-styles";
import { ConfirmButton } from "@/components/confirm-button";
import { DetailsForm } from "@/components/details-form";
import { LinkForm } from "@/components/link-form";
import { SubmitButton } from "@/components/submit-button";
import { getCoordinator } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { getAnswer } from "@/lib/drivers";
import { listLandmarks } from "@/lib/landmarks";
import { messages, whatsappLink } from "@/lib/messages";
import { getPersonPage } from "@/lib/people";
import { peopleWithNotices } from "@/lib/push";
import { getThisSunday } from "@/lib/sundays";
import { listText } from "@/lib/wording";

export const metadata: Metadata = { title: "Person" };

const STATUSES = {
  none: "Rider",
  pending: "Signed up to drive, waiting for you",
  approved: "Approved driver",
  paused: "Driver, paused",
  declined: "Asked to drive, declined",
};

export default async function PersonPage({ params }: PageProps<"/board/people/[id]">) {
  const viewer = await getCoordinator();
  if (!viewer) redirect("/board/login");
  const id = z.uuid().safeParse((await params).id);
  const person = id.success ? await getPersonPage(viewer, id.data) : null;
  if (!person) notFound();

  const { status, firstName } = person;
  const hasNotices = (await peopleWithNotices(viewer)).has(person.id);
  const sunday = await getThisSunday();
  const day = formatDay(sunday.date);
  const landmarks = await listLandmarks();
  const isWaiting = status === "pending" || status === "declined";
  const answer =
    status === "approved" && !sunday.isCancelled ? await getAnswer(viewer, person.id) : null;
  const fields = { id: person.id };

  return (
    <BoardFrame title={person.name} detail={STATUSES[status]} isNarrow>
      {person.samePhoneAs.length > 0 && (
        <p className="mt-2 text-ink-soft">
          Same phone as {listText(person.samePhoneAs)}. They may be family, or the same person
          twice.
        </p>
      )}
      <p className="mt-2 text-ink-soft">
        {hasNotices
          ? "Notifications are on. That doesn’t prove they’ve read one."
          : "Notifications are not on, so call or message them."}
      </p>
      {person.phone && (
        <div className="mt-6 grid grid-cols-2 gap-3">
          <a href={`tel:${person.phone}`} className={buttonClasses("second")}>
            Call
          </a>
          <a
            href={whatsappLink(person.phone, messages.coordinatorToDriver(firstName, day))}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses("second")}
          >
            WhatsApp
          </a>
        </div>
      )}
      {person.requestId && (
        <Link
          href={`/board/request/${person.requestId}`}
          className={`${buttonClasses("text")} mt-2`}
        >
          See their ride for this Sunday
        </Link>
      )}

      <Section title={isWaiting ? "Approve to drive" : "Private link"}>
        <p className="mb-4 text-ink-soft">
          {isWaiting
            ? `Make sure you know who this is and that ${person.shownPhone} is really their number. Approved drivers see riders’ addresses. They offer ${person.usualSeats ?? "no"} seats.`
            : `For ${firstName}’s new phone, or if a phone was lost.`}
        </p>
        {/* The same form before and after approving, so the new link stays on screen. */}
        <LinkForm
          action={isWaiting ? approveDriver : replaceLink}
          personId={person.id}
          firstName={firstName}
          label={isWaiting ? `Approve ${firstName}` : "Create new private link"}
          isMain={status === "pending"}
        />
        {status === "pending" && (
          <ChangeStatus id={person.id} status="declined" label="Decline" title="Decline?">
            {firstName} won’t be able to drive or see any rides. You can approve them later.
          </ChangeStatus>
        )}
      </Section>

      {answer && (
        <Section title="This Sunday">
          <p className="mb-6 text-ink-soft">
            {answer.said === null
              ? `${firstName} hasn’t answered. If they told you, add it here.`
              : answer.said === "yes"
                ? `${firstName} is driving.`
                : `${firstName} said not this week.`}
          </p>
          <AvailabilityForm
            action={answerForDriver}
            answers={answer.answers}
            landmarks={landmarks}
            submitLabel={answer.said === "yes" ? "Save changes" : `${firstName} can drive`}
            forSomeoneElse
            fields={fields}
          />
          {answer.said !== "no" && (
            <ConfirmButton
              label={`${firstName} can’t drive`}
              look="text"
              title={`${firstName} can’t drive this Sunday?`}
              confirmLabel="Yes, save that"
              busyLabel="Saving"
              keepLabel="Go back"
              action={answerNoForDriver}
              fields={fields}
            >
              {person.ridesTaken > 0
                ? "Their rides go back, and the board will show who needs a new driver."
                : "Their seats won’t be offered."}
            </ConfirmButton>
          )}
        </Section>
      )}

      <Section title="Details">
        <DetailsForm
          action={changePerson}
          person={{ firstName, lastName: person.lastName, phone: person.shownPhone }}
          landmark={{
            label: status === "none" ? "Nearest place" : "Drives from",
            // One that has been hidden since has to be chosen again.
            value: landmarks.find((place) => place.id === person.landmarkId)?.id ?? "unsure",
            options: [
              ...landmarks.map(({ id: value, name: label }) => ({ value, label })),
              { value: "unsure", label: "Not sure" },
            ],
          }}
          fields={fields}
        />
      </Section>

      {(status === "approved" || status === "paused") && (
        <Section title="Driving">
          <div className="grid gap-2">
            {status === "approved" ? (
              <ChangeStatus
                id={person.id}
                status="paused"
                label={`Pause ${firstName}`}
                title={`Pause ${firstName}?`}
              >
                {firstName} stops seeing addresses at once
                {person.ridesTaken > 0 && ", and their rides go back for other drivers"}. You
                can bring them back later.
              </ChangeStatus>
            ) : (
              <form action={changeDriverStatus}>
                <input type="hidden" name="id" value={person.id} />
                <input type="hidden" name="status" value="approved" />
                <SubmitButton look="second" busyLabel="Saving">
                  Let {firstName} drive again
                </SubmitButton>
              </form>
            )}
            <ChangeStatus
              id={person.id}
              status="none"
              label="Remove as a driver"
              title={`Remove ${firstName} as a driver?`}
            >
              They can still ask for rides. To drive again they would have to sign up again.
            </ChangeStatus>
          </div>
        </Section>
      )}
    </BoardFrame>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 border-t border-line pt-6">
      <h2 className="mb-2 text-title">{title}</h2>
      {children}
    </section>
  );
}

type ChangeStatusProps = {
  id: string;
  status: "paused" | "declined" | "none";
  label: string;
  title: string;
  children: ReactNode;
};

function ChangeStatus({ id, status, label, title, children }: ChangeStatusProps) {
  return (
    <ConfirmButton
      label={label}
      look="text"
      title={title}
      confirmLabel="Yes, I’m sure"
      busyLabel="Saving"
      keepLabel="Go back"
      action={changeDriverStatus}
      fields={{ id, status }}
    >
      {children}
    </ConfirmButton>
  );
}
