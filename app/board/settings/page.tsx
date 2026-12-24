/** Times for each Sunday, the usual times, and landmarks. */
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import {
  addStarterList,
  changeDefaultTimes,
  changeLandmark,
  changeSunday,
  reorderLandmark,
  showOrHideLandmark,
  signOutEverywhere,
  signOutHere,
} from "@/actions/coordinator";
import { BoardFrame } from "@/components/board-frame";
import { ConfirmButton } from "@/components/confirm-button";
import { LandmarkForm } from "@/components/landmark-form";
import { NoticeSwitch } from "@/components/notice-switch";
import { SubmitButton } from "@/components/submit-button";
import { TimesForm } from "@/components/times-form";
import { getCoordinator } from "@/lib/auth";
import { formatDay, formatTime } from "@/lib/dates";
import { listAllLandmarks } from "@/lib/landmarks";
import { getSettings } from "@/lib/sundays";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const viewer = await getCoordinator();
  if (!viewer) redirect("/board/login");
  const { sundays, defaults } = await getSettings(viewer);
  const landmarks = await listAllLandmarks(viewer);

  return (
    <BoardFrame title="Settings" isNarrow>
      <h2 className="mt-10 mb-2 text-title">Sundays</h2>
      {sundays.map((sunday) => (
        <Fold
          key={sunday.id}
          title={formatDay(sunday.date)}
          detail={
            sunday.isCancelled ? "No rides" : `Service at ${formatTime(sunday.serviceTime)}`
          }
        >
          <TimesForm action={changeSunday} times={sunday} sunday={sunday} />
        </Fold>
      ))}
      <Fold title="Usual times" detail="Used for Sundays further ahead">
        <TimesForm action={changeDefaultTimes} times={defaults} />
      </Fold>

      <h2 className="mt-14 text-title">Landmarks</h2>
      <p className="mt-2 mb-2 text-ink-soft">
        Use well-known places, not streets. Hidden ones stay on past requests.
      </p>
      {landmarks.length === 0 && (
        <form action={addStarterList} className="my-4">
          <SubmitButton busyLabel="Adding">Use the starter list</SubmitButton>
        </form>
      )}
      {landmarks.map((landmark, index) => (
        <Fold
          key={landmark.id}
          title={landmark.name}
          detail={landmark.isActive ? undefined : "Hidden"}
        >
          <LandmarkForm action={changeLandmark} landmark={landmark} />
          <div className="grid grid-cols-2 gap-3">
            {index > 0 && (
              <RowButton
                action={reorderLandmark}
                fields={{ id: landmark.id, step: "up" }}
                label="Move up"
              />
            )}
            {index < landmarks.length - 1 && (
              <RowButton
                action={reorderLandmark}
                fields={{ id: landmark.id, step: "down" }}
                label="Move down"
              />
            )}
            <RowButton
              action={showOrHideLandmark}
              fields={{ id: landmark.id, show: landmark.isActive ? "no" : "yes" }}
              label={landmark.isActive ? "Hide" : "Show"}
            />
          </div>
        </Fold>
      ))}
      <Fold title="Add a landmark">
        {/* The new total gives an empty form after each one is added. */}
        <LandmarkForm key={landmarks.length} action={changeLandmark} />
      </Fold>

      <h2 className="mt-14 mb-4 text-title">Notifications</h2>
      <NoticeSwitch
        who="coordinator"
        label="On this device"
        detail="When a request, a driver or an offer needs you"
      />
      <p className="mt-2 text-small text-ink-soft">
        They keep coming after you’re signed out for the day. Sign out below to stop them.
      </p>

      <h2 className="mt-14 text-title">Signing out</h2>
      <div className="mt-4 grid gap-3">
        <form action={signOutHere}>
          <SubmitButton look="second" busyLabel="Signing out">
            Sign out of this device
          </SubmitButton>
        </form>
        <ConfirmButton
          label="Sign out all coordinator devices"
          title="Sign out everywhere?"
          confirmLabel="Yes, sign out all"
          busyLabel="Signing out"
          keepLabel="Stay signed in"
          action={signOutEverywhere}
        >
          Every coordinator device will need the password again, including this one.
        </ConfirmButton>
      </div>
    </BoardFrame>
  );
}

/** A line that opens to show its form, so the page stays short. */
function Fold({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <details className="border-b border-line">
      <summary className="min-h-12 cursor-pointer py-4">
        {title}
        {detail && <span className="block text-small text-ink-soft">{detail}</span>}
      </summary>
      <div className="pt-2 pb-8">{children}</div>
    </details>
  );
}

function RowButton({
  action,
  fields,
  label,
}: {
  action: (form: FormData) => Promise<void>;
  fields: Record<string, string>;
  label: string;
}) {
  return (
    <form action={action}>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton look="text" busyLabel="Saving">
        {label}
      </SubmitButton>
    </form>
  );
}
