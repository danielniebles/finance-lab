import { Meter, Money } from "@/components/ds";
import { TONE_CLASSES, toneForCoverage } from "@/lib/status";
import { daysUntil } from "@/lib/vault-display";
import type { RecurringExpenseRow } from "@/lib/queries/recurring";

// Shared by the recurring list rows and the expense dialog.

export function statusLabel(item: RecurringExpenseRow): string {
  if (item.status === "DueSoon") {
    const days = daysUntil(new Date(item.nextDueDate));
    if (days === 0) return "Due today";
    if (days > 0) return `Due in ${days} ${days === 1 ? "day" : "days"}`;
    return "Due soon";
  }
  return item.status;
}

/** How much of the expense its vault's balance covers, as a meter + label. */
export function CoverageCell({ item }: { item: RecurringExpenseRow }) {
  if (!item.fundingVaultId) return <span className="text-xs text-muted-foreground">No vault</span>;
  const tone = toneForCoverage(item.covered, item.estimatedAmount);
  const short = Math.max(0, item.estimatedAmount - item.covered);
  return (
    <span className="flex min-w-0 flex-col gap-1.5">
      <span className="truncate text-xs">
        {short < 0.5 ? (
          <span className={TONE_CLASSES.positive.text}>Fully covered</span>
        ) : (
          <>
            <Money value={item.covered} tone={tone} />
            <span className="text-muted-foreground">
              {" "}
              · <Money value={short} /> short
            </span>
          </>
        )}
      </span>
      <Meter label={`${item.name} covered by its vault`} value={item.covered} max={item.estimatedAmount} tone={tone} size="sm" />
    </span>
  );
}

/** What it asks for: a monthly part, or nothing monthly when it's covered by date (ADR-093). */
export function SetAside({ item }: { item: RecurringExpenseRow }) {
  if (item.fundingVaultId && !item.inBudget && item.setAsideThisMonth < 1) return <span className="text-sm text-muted-foreground">By date</span>;
  return (
    <>
      <Money value={item.setAsideThisMonth} />
      <span className="text-xs text-muted-foreground">/mo</span>
    </>
  );
}
