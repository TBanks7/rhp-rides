/** "Not Ada?" Families share phones, so this picks who is using it now. */
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { choosePerson, chooseSomeoneElse } from "@/actions/rider";
import { SubmitButton } from "@/components/submit-button";
import { rememberedPeople } from "@/lib/auth";

export const metadata: Metadata = { title: "Who is this?" };

export default async function SwitchPage() {
  const people = await rememberedPeople();
  if (people.length === 0) redirect("/");
  return (
    <>
      <h1 className="text-heading">Who&rsquo;s using this phone?</h1>
      <div className="mt-8 grid gap-3">
        {people.map((person) => (
          <form key={person.sessionId} action={choosePerson}>
            <input type="hidden" name="sessionId" value={person.sessionId} />
            <SubmitButton look="second">{person.firstName}</SubmitButton>
          </form>
        ))}
        <form action={chooseSomeoneElse}>
          <SubmitButton look="text">Someone else</SubmitButton>
        </form>
      </div>
    </>
  );
}
