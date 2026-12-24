"use client";

/** Turns notifications on or off for this device, or says why it cannot. */
import type { NoticesFor } from "@/actions/notices";
import { APP_NAME } from "@/lib/site";
import { IphoneGuide } from "./iphone-guide";
import { Switch } from "./switch";
import { useNotices } from "./use-notices";

type NoticeSwitchProps = {
  who: NoticesFor;
  label: string;
  detail?: string;
  /** For the board, where only turning them on is worth the space. */
  onlyWhenOff?: boolean;
};

export function NoticeSwitch({ who, label, detail, onlyWhenOff = false }: NoticeSwitchProps) {
  const { state, isBusy, hasFailed, turnOn, turnOff } = useNotices(who);
  const isQuiet = state === "on" || state === "unsupported" || state === "blocked";
  if (state === "checking" || (onlyWhenOff && isQuiet)) return null;
  return (
    <div className="border-y border-line py-1">
      {(state === "on" || state === "off") && (
        <Switch
          label={label}
          detail={detail}
          isOn={state === "on"}
          busy={isBusy}
          onClick={state === "on" ? turnOff : turnOn}
        />
      )}
      {state === "needs-home-screen" && (
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center py-3">{label}</summary>
          <div className="pb-4">
            <IphoneGuide who={who} />
          </div>
        </details>
      )}
      {state === "blocked" && (
        <p className="py-3 text-ink-soft">
          Notifications are blocked here. To allow them, open the settings for this site from
          the icon beside its address. If you use the Home Screen icon, open your phone’s
          settings, then Notifications, then {APP_NAME}.
        </p>
      )}
      {state === "unsupported" && (
        <p className="py-3 text-ink-soft">
          This browser can’t show notifications. Try Chrome on Android, or Safari on an iPhone.
        </p>
      )}
      {hasFailed && (
        <p role="alert" className="pb-3">
          That didn’t work. Check your connection and try again.
        </p>
      )}
    </div>
  );
}
