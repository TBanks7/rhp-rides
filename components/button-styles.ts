/**
 * How buttons look. Four looks, used by importance:
 * - main: the one obvious action on a screen
 * - second: an alternative beside it
 * - text: a quiet way out, such as "Not this week"
 * - danger: cancelling or deleting, always with a confirmation step
 *
 * Kept apart from button.tsx, which only runs in the browser, so that server
 * pages can use these styles for links.
 */
export type ButtonLook = "main" | "second" | "text" | "danger";

const LOOKS: Record<ButtonLook, string> = {
  main: "bg-primary text-surface hover:bg-primary-press active:bg-primary-press",
  second: "border border-ink text-ink hover:bg-line active:bg-line",
  text: "text-ink-soft hover:text-ink active:text-ink",
  // Outlined, not a block of red. The words say what it does.
  danger: "border border-danger text-danger hover:bg-line active:bg-line",
};

/** The same styles for a link that should look like a button. */
export function buttonClasses(look: ButtonLook): string {
  return `inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-center font-medium transition-colors ${LOOKS[look]}`;
}
