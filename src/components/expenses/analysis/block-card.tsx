import Link from "next/link";
import { Meter, Money, StatusChip } from "@/components/ds";
import { BLOCK_META, type BlockTotals } from "@/lib/spending-blocks";
import { toneForBudgetUsed } from "@/lib/status";
import { cn } from "@/lib/utils";

export type BlockDetail = { label: string; value: React.ReactNode; dot?: string };

function BlockChip({ totals }: { totals: BlockTotals }) {
  if (totals.over > 0) {
    return (
      <StatusChip tone="caution">
        +<Money value={totals.over} />
      </StatusChip>
    );
  }
  if (totals.budget === 0) return null;
  return (
    <StatusChip tone="positive">
      <Money value={totals.left} /> left
    </StatusChip>
  );
}

// One block (ADR-082): spent vs budget, a meter and two or three readings.
// The card is a filter: it links to the table narrowed to the block, or back
// to every block when it's the active one.
export function BlockCard({
  totals,
  details,
  href,
  active,
}: {
  totals: BlockTotals;
  details: BlockDetail[];
  href: string;
  active: boolean;
}) {
  const meta = BLOCK_META[totals.block];
  const pct = totals.budget > 0 ? (totals.spent / totals.budget) * 100 : null;
  const tone = pct !== null ? toneForBudgetUsed(pct) : "neutral";

  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-card p-5 transition-colors hover:bg-muted/30",
        active ? "border-primary/50 ring-1 ring-primary/30" : "border-border/60",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-heading text-sm font-semibold">
          <span aria-hidden className={cn("size-2 rounded-sm", meta.dot)} />
          {meta.label}
        </h2>
        <BlockChip totals={totals} />
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <Money value={totals.spent} className="text-2xl font-semibold" />
        <span className="text-sm text-muted-foreground">
          of <Money value={totals.budget} className="text-foreground" />
        </span>
      </div>
      <Meter label={`${meta.label} budget used`} value={totals.spent} max={totals.budget || 1} tone={tone} />
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
        {details.map((d) => (
          <div key={d.label} className="contents">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              {d.dot && <span aria-hidden className={cn("size-2 rounded-sm", d.dot)} />}
              {d.label}
            </dt>
            <dd className="text-right">{d.value}</dd>
          </div>
        ))}
      </dl>
    </Link>
  );
}
