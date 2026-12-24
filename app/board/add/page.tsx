/** Adds a request for someone who phones or texts instead of using the app. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { addRide } from "@/actions/coordinator";
import { BoardFrame } from "@/components/board-frame";
import { buttonClasses } from "@/components/button-styles";
import { PeopleList } from "@/components/people-list";
import { RequestForm } from "@/components/request-form";
import { getCoordinator } from "@/lib/auth";
import { getPersonForRequest, listPeople } from "@/lib/board";
import { currentTime } from "@/lib/clock";
import { formatDay } from "@/lib/dates";
import { listLandmarks } from "@/lib/landmarks";
import { openDirections, readyTimes } from "@/lib/rides";
import { getThisSunday } from "@/lib/sundays";

export const metadata: Metadata = { title: "Add a request" };

export default async function AddPage({ searchParams }: PageProps<"/board/add">) {
  const viewer = await getCoordinator();
  if (!viewer) redirect("/board/login");
  const sunday = await getThisSunday();
  const { person: chosen } = await searchParams;
  const day = formatDay(sunday.date);

  if (openDirections(sunday, currentTime()).length === 0) {
    return (
      <BoardFrame title="Add a request" detail={`There are no rides on ${day}.`} isNarrow>
        <Link href="/board" className={`${buttonClasses("second")} mt-8`}>
          Go to the board
        </Link>
      </BoardFrame>
    );
  }

  if (chosen === undefined) {
    return (
      <BoardFrame title="Add a request" detail={`For ${day}`} isNarrow>
        <Link href="/board/add?person=new" className={`${buttonClasses("main")} mt-8`}>
          Someone new
        </Link>
        <h2 className="mt-10 text-title">Someone who has used the app</h2>
        <PeopleList
          people={(await listPeople(viewer, sunday)).map((known) => ({
            id: known.id,
            name: known.name,
            ...(known.hasRequest
              ? { detail: "Already has a request. Change it from the board." }
              : {
                  detail: known.landmarkName ? `Near ${known.landmarkName}` : undefined,
                  href: `/board/add?person=${known.id}`,
                }),
          }))}
          nobody="Nobody by that name. Add them as someone new."
        />
      </BoardFrame>
    );
  }

  const isNew = chosen === "new";
  const id = z.uuid().safeParse(chosen);
  const person = id.success ? await getPersonForRequest(viewer, id.data) : null;
  if (!isNew && !person) notFound();

  return (
    <BoardFrame title={person?.name ?? "Someone new"} detail={`Request for ${day}`} isNarrow>
      <div className="mt-8">
        <RequestForm
          action={addRide}
          landmarks={await listLandmarks()}
          day="This Sunday"
          readyTimes={readyTimes(sunday, currentTime())}
          answers={person?.answers ?? {}}
          isNewPerson={isNew}
          promise="told"
          forSomeoneElse
          submitLabel="Add this request"
          busyLabel="Adding"
          fields={id.success ? { personId: id.data } : {}}
        />
      </div>
    </BoardFrame>
  );
}
