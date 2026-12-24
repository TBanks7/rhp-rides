/** Said before someone asks, so a late request is never a surprise. */
import { formatTime, torontoTime } from "@/lib/dates";
import { Notice } from "./notice";

export function LateNotice({ cutoffAt }: { cutoffAt: Date }) {
  return (
    <Notice className="mt-6">
      Requests closed at {formatTime(torontoTime(cutoffAt))} on Saturday. You can still ask, but
      we can&rsquo;t promise a ride. The coordinator will contact you.
    </Notice>
  );
}
