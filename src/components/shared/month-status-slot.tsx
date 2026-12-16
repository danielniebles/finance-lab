import { StatusChip } from "@/components/ds";

/**
 * The one slot beside a month navigator's label: "In progress" (a status) on
 * the running month, "Today" (an action back to it) on any other. Same place,
 * so nothing shifts when you step through months. The chip is hidden on
 * phones, where the label is short and the row also holds the wallet.
 */
export function MonthStatusSlot({
  isCurrent,
  currentLabel,
  onToday,
  showInProgress = true,
}: {
  isCurrent: boolean;
  /** The running month, for the button's accessible name ("December 2026"). */
  currentLabel: string;
  onToday: () => void;
  showInProgress?: boolean;
}) {
  if (isCurrent) {
    return showInProgress ? (
      <StatusChip tone="info" className="max-sm:hidden">In progress</StatusChip>
    ) : null;
  }
  return (
    <button
      type="button"
      onClick={onToday}
      aria-label={`Go to this month, ${currentLabel}`}
      className="inline-flex h-6 shrink-0 items-center rounded-full bg-primary/10 px-2.5 text-xs font-semibold text-primary transition-colors outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring"
    >
      Today
    </button>
  );
}
