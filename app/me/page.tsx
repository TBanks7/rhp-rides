/** Someone's own details, and signing out. Phase 5 adds "Delete my information". */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { saveDetails, signOut } from "@/actions/rider";
import { buttonClasses } from "@/components/button-styles";
import { ConfirmButton } from "@/components/confirm-button";
import { DetailsForm } from "@/components/details-form";
import { NoticeChoice } from "@/components/notice-choice";
import { NoticeSwitch } from "@/components/notice-switch";
import { getPerson } from "@/lib/auth";
import { getDriverStatus } from "@/lib/drivers";
import { getNoticeSettings } from "@/lib/push";
import { getMyDetails } from "@/lib/rider";

export const metadata: Metadata = { title: "My details" };

export default async function MePage() {
  const viewer = await getPerson();
  if (!viewer) redirect("/");
  const { firstName, lastName, phone } = await getMyDetails(viewer);
  const { weeklyReminder, openRides } = await getNoticeSettings(viewer);
  const isDriver = (await getDriverStatus(viewer)).status === "approved";
  return (
    <>
      <h1 className="text-heading">My details</h1>
      <p className="mt-2 mb-8 text-ink-soft">
        To change where we pick you up, change your ride instead.
      </p>
      <DetailsForm action={saveDetails} person={{ firstName, lastName, phone }} />

      <h2 className="mt-12 mb-4 text-title">Notifications</h2>
      <NoticeSwitch
        who="person"
        label="On this phone"
        detail="News about your own rides, and the choices below"
      />
      <NoticeChoice
        which="weeklyReminder"
        label="Ask me on Thursdays"
        detail={isDriver ? "Whether you can drive on Sunday" : "Whether you need a ride"}
        isOn={weeklyReminder}
      />
      {isDriver && (
        <NoticeChoice
          which="openRides"
          label="Tell me who needs a ride"
          detail="New rides near you, and any still open on Saturday"
          isOn={openRides}
        />
      )}

      <div className="mt-8 grid gap-2 border-t border-line pt-6">
        <Link href="/code" className={buttonClasses("second")}>
          Get a code
        </Link>
        <ConfirmButton
          label="Sign out of this phone"
          look="second"
          title="Sign out?"
          confirmLabel="Yes, sign out"
          busyLabel="Signing out"
          keepLabel="Stay signed in"
          action={signOut}
        >
          This phone will forget you. Your ride stays booked, but you won&rsquo;t see it here.
        </ConfirmButton>
        <Link href="/" className={buttonClasses("text")}>
          Go to the home page
        </Link>
      </div>
    </>
  );
}
