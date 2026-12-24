/**
 * Every building block on one page, with invented content, for checking the
 * design. It answers "not found" on the live site.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ChoiceGroup } from "@/components/choice";
import { Field } from "@/components/field";
import { LinkRow } from "@/components/link-row";
import { SeatPicker } from "@/components/seat-picker";
import { Seats } from "@/components/seats";
import { Status } from "@/components/status";
import { formatTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Building blocks" };

const sectionHeading = "mt-14 mb-4 text-title";

export default function PreviewPage() {
  if (process.env.VERCEL_ENV === "production") notFound();

  return (
    <>
      <h1 className="text-heading">Building blocks</h1>
      <p className="mt-2 text-ink-soft">Everyone on this page is invented.</p>

      <h2 className={sectionHeading}>Main choices</h2>
      <div className="border-t border-line">
        <LinkRow href="#ride" title="I need a ride" detail="To church, home, or both" />
        <LinkRow href="#drive" title="I can drive" detail="Even one empty seat helps" />
      </div>

      <h2 className={sectionHeading}>Seats and cards</h2>
      <div className="grid gap-4">
        <Card title="Ben, to church" headingLevel={3}>
          <Seats taken={3} total={4} />
          <ul className="mt-4 divide-y divide-line border-t border-line">
            <li className="py-3">
              <p className="font-medium">Ada and 1 other</p>
              <p className="text-ink-soft">
                Near Trent University, ready from {formatTime("09:15")}
              </p>
            </li>
            <li className="pt-3">
              <p className="font-medium">Joy</p>
              <p className="text-ink-soft">
                Near Trent University, ready from {formatTime("09:15")}
              </p>
            </li>
          </ul>
        </Card>
        <Card title="Grace, ride home" headingLevel={3}>
          <Seats taken={3} total={3} />
        </Card>
      </div>

      <h2 className={sectionHeading}>Status</h2>
      <div className="grid gap-3">
        <Status kind="waiting">Finding you a driver</Status>
        <Status kind="confirmed">Ben is picking you up</Status>
        <Status kind="moving">You&rsquo;re on your way</Status>
        <Status kind="problem">We&rsquo;re finding you another driver</Status>
        <Status kind="ended">Ride cancelled</Status>
      </div>

      <h2 className={sectionHeading}>Buttons</h2>
      <div className="grid gap-3">
        <Button>Yes, same as usual</Button>
        <Button look="second">Change something</Button>
        <Button look="text">Not this week</Button>
        <Button look="danger">Cancel my ride</Button>
        <Button busy busyLabel="Requesting your ride">
          Request my ride
        </Button>
        <Button disabled>Needs 4 seats, you have 2</Button>
      </div>

      <h2 className={sectionHeading}>Form fields</h2>
      <form className="grid gap-7">
        <Field name="firstName" label="First name" autoComplete="given-name" />
        <Field
          name="phone"
          label="Mobile number"
          type="tel"
          autoComplete="tel"
          defaultValue="705-555-01"
          error="Enter a 10-digit phone number"
        />
        <Field
          name="address"
          label="Street address"
          autoComplete="street-address"
          hint="Our approved drivers and the coordinator can see this."
        />
        <Field name="unit" label="Unit or buzzer" optional />
        <SeatPicker
          name="headcount"
          label="How many people, including you?"
          counting="people"
          max={8}
          defaultValue={2}
        />
        <SeatPicker
          name="seats"
          label="How many empty seats do you have?"
          counting="empty seats"
          max={7}
          defaultValue={3}
        />
        <ChoiceGroup
          name="direction"
          label="Which way?"
          defaultValue="both"
          options={[
            { value: "both", label: "Both ways" },
            { value: "to_church", label: "To church only" },
            { value: "from_church", label: "Home only", detail: "After the service" },
          ]}
        />
        <ChoiceGroup
          name="adult"
          label="Is an adult (18 or over) travelling?"
          error="Choose yes or no"
          options={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
        />
      </form>
    </>
  );
}
