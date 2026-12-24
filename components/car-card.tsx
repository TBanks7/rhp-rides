/** One driver's car on the board: seats, and who is in each trip. */
import Link from "next/link";
import type { BoardCar } from "@/lib/board";
import { messages, whatsappLink } from "@/lib/messages";
import { DIRECTION_NAMES, peopleText, STATUS_NAMES } from "@/lib/wording";
import { buttonClasses } from "./button-styles";
import { Card } from "./card";
import { Seats } from "./seats";

export function CarCard({ car, day }: { car: BoardCar; day: string }) {
  const hasTwoTrips = car.trips.some((trip) => trip.trip === 2);
  return (
    <Card title={car.name} headingLevel={3}>
      {car.landmarkName && <p className="text-ink-soft">From {car.landmarkName}</p>}
      <ul className="mt-3 divide-y divide-line border-y border-line">
        {car.trips.map((trip) => (
          <li key={`${trip.direction}-${trip.trip}`} className="py-3">
            <p className="mb-1.5 font-medium">
              {DIRECTION_NAMES[trip.direction]}
              {hasTwoTrips && `, trip ${trip.trip}`}
            </p>
            <Seats taken={car.seats - trip.free} total={car.seats} />
            {trip.riders.map((rider) => (
              <Link
                key={rider.requestId}
                href={`/board/request/${rider.requestId}`}
                className="flex min-h-12 items-center underline-offset-4 hover:underline"
              >
                <span>
                  {rider.name}
                  <span className="text-ink-soft">
                    , {peopleText(rider.headcount)}
                    {rider.status !== "confirmed" && `, ${STATUS_NAMES[rider.status]}`}
                  </span>
                </span>
              </Link>
            ))}
          </li>
        ))}
      </ul>
      {car.phone && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <a href={`tel:${car.phone}`} className={buttonClasses("second")}>
            Call
          </a>
          <a
            href={whatsappLink(car.phone, messages.coordinatorToDriver(car.firstName, day))}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses("second")}
          >
            WhatsApp
          </a>
        </div>
      )}
    </Card>
  );
}
