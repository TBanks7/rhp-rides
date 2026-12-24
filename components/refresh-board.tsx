"use client";

/**
 * Says how old the board is and refreshes it, by button or when someone comes
 * back to the page. It never refreshes on a timer: that would keep the
 * database awake and use up the free allowance (SPEC.md 5).
 */
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button } from "./button";

export function RefreshBoard({ loadedAt }: { loadedAt: number }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [now, setNow] = useState(loadedAt);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const onReturn = () => {
      if (document.visibilityState === "visible") startTransition(() => router.refresh());
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [router]);

  const minutes = Math.max(0, Math.floor((now - loadedAt) / 60_000));
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4">
      <p className="text-small text-ink-soft">
        {minutes === 0 ? "Updated just now" : `Updated ${minutes} min ago`}
      </p>
      <div>
        <Button
          look="text"
          busy={isPending}
          busyLabel="Refreshing"
          onClick={() => startTransition(() => router.refresh())}
        >
          Refresh
        </Button>
      </div>
    </div>
  );
}
