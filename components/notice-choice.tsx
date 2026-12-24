"use client";

/** One kind of notification, on or off for this person on all their phones. */
import { useOptimistic } from "react";
import { chooseNotices } from "@/actions/notices";
import { Switch } from "./switch";

type NoticeChoiceProps = {
  which: "weeklyReminder" | "openRides";
  label: string;
  detail?: string;
  isOn: boolean;
};

export function NoticeChoice({ which, label, detail, isOn }: NoticeChoiceProps) {
  // Moves at once, and moves back if saving fails.
  const [shown, setShown] = useOptimistic(isOn);
  return (
    <form
      action={async (form) => {
        setShown(!isOn);
        await chooseNotices(form);
      }}
    >
      <input type="hidden" name="which" value={which} />
      <input type="hidden" name="on" value={isOn ? "no" : "yes"} />
      <Switch label={label} detail={detail} isOn={shown} busy={shown !== isOn} />
    </form>
  );
}
