/** Everyone the app knows, in three lists. The first is people waiting to be approved. */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BoardFrame } from "@/components/board-frame";
import { PeopleList } from "@/components/people-list";
import { getCoordinator } from "@/lib/auth";
import { getPeople } from "@/lib/people";
import { peopleWithNotices } from "@/lib/push";

export const metadata: Metadata = { title: "People" };

type Person = Awaited<ReturnType<typeof getPeople>>[number];

const LISTS = {
  new: {
    label: "To approve",
    has: (person: Person) => person.status === "pending",
    nobody: "Nobody is waiting to be approved.",
  },
  drivers: {
    label: "Drivers",
    has: (person: Person) => ["approved", "paused", "declined"].includes(person.status),
    nobody: "No drivers by that name.",
  },
  riders: {
    label: "Riders",
    has: (person: Person) => person.isRider,
    nobody: "No riders by that name.",
  },
};

export default async function PeoplePage({ searchParams }: PageProps<"/board/people">) {
  const viewer = await getCoordinator();
  if (!viewer) redirect("/board/login");
  const { list } = await searchParams;
  const chosen = list === "drivers" || list === "riders" ? list : "new";
  const people = await getPeople(viewer);
  const withNotices = await peopleWithNotices(viewer);
  const shown = people.filter(LISTS[chosen].has);

  return (
    <BoardFrame title="People" isNarrow>
      <nav aria-label="Lists" className="mt-4 flex flex-wrap gap-x-5 border-b border-line">
        {Object.entries(LISTS).map(([key, { label, has }]) => (
          <Link
            key={key}
            href={key === "new" ? "/board/people" : `/board/people?list=${key}`}
            aria-current={key === chosen ? "page" : undefined}
            className="-mb-px inline-flex min-h-12 items-center border-b border-transparent text-ink-soft aria-[current]:border-ink aria-[current]:text-ink"
          >
            {label} ({people.filter(has).length})
          </Link>
        ))}
      </nav>
      {chosen === "new" && shown.length === 0 ? (
        <p className="mt-6 text-ink-soft">{LISTS.new.nobody}</p>
      ) : (
        <PeopleList
          // A search belongs to one list.
          key={chosen}
          people={shown.map((person) => ({
            id: person.id,
            name: person.name,
            detail: [
              describe(person, chosen === "riders"),
              withNotices.has(person.id) ? "Notifications on" : "Notifications not on",
            ]
              .filter(Boolean)
              .join(". "),
            href: `/board/people/${person.id}`,
          }))}
          nobody={LISTS[chosen].nobody}
        />
      )}
    </BoardFrame>
  );
}

function describe(person: Person, asRider: boolean): string | undefined {
  if (asRider) return person.landmarkName ? `Near ${person.landmarkName}` : undefined;
  if (person.status === "paused") return "Paused";
  if (person.status === "declined") return "Declined";
  if (person.status === "pending") return "Signed up to drive";
  if (person.isDriving === null) return "Hasn’t answered for this Sunday";
  return person.isDriving ? "Driving this Sunday" : "Not driving this Sunday";
}
