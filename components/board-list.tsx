"use client";

/**
 * Everyone who asked for a ride, with search and filters. The search happens
 * on this device, so names never go into a web address or a server log.
 */
import Link from "next/link";
import { useState } from "react";
import type { BoardRequest } from "@/lib/board";
import { formatTime } from "@/lib/dates";
import type { LegStatus } from "@/lib/rides";
import { DIRECTION_NAMES, listText, peopleText, STATUS_NAMES } from "@/lib/wording";
import { Field } from "./field";
import { Select } from "./select";
import { Status, type StatusKind } from "./status";

const KIND_OF: Record<LegStatus, StatusKind> = {
  held: "problem",
  open: "waiting",
  offered: "waiting",
  confirmed: "confirmed",
  picked_up: "moving",
  completed: "confirmed",
  cancelled: "ended",
};

export function BoardList({ requests }: { requests: BoardRequest[] }) {
  const [search, setSearch] = useState("");
  const [direction, setDirection] = useState("");
  const [status, setStatus] = useState("");

  const wanted = search.trim().toLowerCase();
  const shown = requests.filter((request) => {
    const words = `${request.name} ${request.landmarkName ?? ""}`.toLowerCase();
    // Both filters must match the same ride, not one ride each.
    const hasLeg = request.legs.some(
      (leg) =>
        (!direction || leg.direction === direction) && (!status || leg.status === status),
    );
    return words.includes(wanted) && (hasLeg || (!direction && !status));
  });

  return (
    <>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Field
          name="search"
          label="Name or place"
          type="search"
          autoComplete="off"
          required={false}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select
          name="direction-filter"
          label="Direction"
          placeholder="Both"
          options={Object.entries(DIRECTION_NAMES).map(([value, label]) => ({ value, label }))}
          value={direction}
          onChange={(event) => setDirection(event.target.value)}
        />
        <Select
          name="status-filter"
          label="Status"
          placeholder="All"
          options={(
            ["held", "open", "offered", "confirmed", "picked_up", "completed"] as const
          ).map((value) => ({ value, label: STATUS_NAMES[value] }))}
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        />
      </div>
      <p role="status" className="mt-4 text-small text-ink-soft">
        {shown.length === requests.length
          ? `${requests.length} ${requests.length === 1 ? "request" : "requests"}`
          : `${shown.length} of ${requests.length} requests`}
      </p>
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {shown.map((request) => (
          <li key={request.id}>
            <Link href={`/board/request/${request.id}`} className="block py-4">
              <span className="block font-medium">{request.name}</span>
              <span className="block text-ink-soft">
                {[
                  peopleText(request.headcount),
                  request.landmarkName ? `near ${request.landmarkName}` : "no landmark yet",
                  request.readyFrom && `ready from ${formatTime(request.readyFrom)}`,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
              {request.samePhoneAs.length > 0 && (
                <span className="mt-1 block text-small text-ink-soft">
                  Same phone as {listText(request.samePhoneAs)}
                </span>
              )}
              <span className="mt-2 grid gap-1 text-small">
                {request.legs.map((leg) => (
                  <Status key={leg.direction} kind={KIND_OF[leg.status]}>
                    {DIRECTION_NAMES[leg.direction]}: {STATUS_NAMES[leg.status]}
                    {leg.driverName && `, ${leg.driverName}`}
                  </Status>
                ))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
