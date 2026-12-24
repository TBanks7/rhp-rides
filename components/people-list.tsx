"use client";

/** Finds a person by name. Searches on this device, so names stay out of web addresses. */
import Link from "next/link";
import { useState } from "react";
import { Field } from "./field";

type PeopleListProps = {
  people: {
    id: string;
    name: string;
    detail?: string;
    /** Left out when there is nothing to open. */
    href?: string;
  }[];
  nobody: string;
};

export function PeopleList({ people, nobody }: PeopleListProps) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = people.filter((person) => person.name.toLowerCase().includes(wanted));
  return (
    <>
      <Field
        name="search"
        label="Name"
        type="search"
        autoComplete="off"
        required={false}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="mt-4"
      />
      {shown.length === 0 && <p className="mt-4 text-ink-soft">{nobody}</p>}
      {shown.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {shown.map(({ id, name, detail, href }) => {
            const words = (
              <>
                {name}
                {detail && <span className="block text-small text-ink-soft">{detail}</span>}
              </>
            );
            return (
              <li key={id}>
                {href ? (
                  <Link href={href} className="block min-h-12 py-3">
                    {words}
                  </Link>
                ) : (
                  <p className="py-3">{words}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
