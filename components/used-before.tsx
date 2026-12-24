/** For someone who used the app on another phone. Gives no number out (18.3). */
import Link from "next/link";

export function UsedBefore() {
  return (
    <details className="border-b border-line">
      <summary className="flex min-h-12 cursor-pointer items-center py-3 text-ink-soft">
        Used this before on another phone?
      </summary>
      <p className="pb-4 text-ink-soft">
        Ask the ride coordinator for your private link, at church or in the church WhatsApp
        group. Open it on this phone and it will remember you.
      </p>
      <p className="text-ink-soft">
        If you still have the other phone, you can use a code from it instead.
      </p>
      <Link
        href="/code"
        className="mb-2 inline-flex min-h-12 items-center underline underline-offset-4"
      >
        Enter a code
      </Link>
    </details>
  );
}
