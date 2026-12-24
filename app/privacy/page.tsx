/** What we keep about people and why, in plain words (SPEC.md 11.10). */
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CHURCH_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Your information" };

export default function PrivacyPage() {
  return (
    <>
      <h1 className="text-heading">Your information</h1>
      <p className="mt-2 text-ink-soft">
        We use it only to arrange rides to and from {CHURCH_NAME}.
      </p>
      <Section title="What we keep">
        <p>Your name, mobile number, pickup address and nearest landmark.</p>
        <p>
          If you drive: where you usually start, how many seats you have, and which Sundays you
          drive. We do not keep copies of licences or insurance papers.
        </p>
        <p>
          For each ride: how many people, the time, whether an adult is travelling, whether you
          need a car seat, and any note you write.
        </p>
      </Section>
      <Section title="Who sees it">
        <p>
          <strong className="font-medium">The coordinator</strong> sees everything, to arrange
          the rides.
        </p>
        <p>
          <strong className="font-medium">Drivers the coordinator has approved</strong> see
          pickup addresses for the coming Sunday, so they can choose a ride near them.
        </p>
        <p>
          <strong className="font-medium">Your own driver</strong> also sees your name, number
          and note, once they agree to take you. You see their first name and number.
        </p>
        <p>
          When your driver taps <strong className="font-medium">Open in maps</strong>, your
          street address goes to the maps app on their phone, such as Google Maps or Apple Maps.
        </p>
        <p>
          If you turn on <strong className="font-medium">notifications</strong>, they reach your
          phone through the company that makes its browser, such as Google or Apple. They are
          locked so that only your phone can read them, and they never hold a last name, a
          number or an address.
        </p>
        <p>Nobody else sees it. We never sell it, and there is no advertising or tracking.</p>
      </Section>
      <Section title="Where it is kept">
        <p>
          On computers in the United States, run by the companies that host this app. Phone
          numbers, addresses and notes are locked with a code before they are saved.
        </p>
      </Section>
      <Section title="How long we keep it">
        <p>We erase the address and note on each ride 30 days after that Sunday.</p>
        <p>We delete your contact details after 12 months without a ride.</p>
      </Section>
      <Section title="Your choices">
        <p>You can change your name and number at any time under My details.</p>
        <p>To have your information deleted, or to ask a question, speak to the coordinator.</p>
      </Section>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 grid gap-3 border-t border-line pt-6">
      <h2 className="text-title">{title}</h2>
      {children}
    </section>
  );
}
