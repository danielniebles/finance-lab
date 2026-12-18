import { Meter, Money } from "@/components/ds";
import type { EssentialRow } from "@/lib/spending-blocks";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className={cn("h-1.5 w-3 rounded-full", TONE_CLASSES.info.fill)} />
        Spent this period
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-0.5 rounded-full bg-foreground" />
        Budget
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className={cn("size-2 rotate-45 rounded-[1px]", TONE_CLASSES.caution.fill)} />
        Average
      </span>
    </div>
  );
}

function EssentialLine({ row }: { row: EssentialRow }) {
  return (
    <li className="flex flex-col gap-2 rounded-xl bg-muted/40 px-4 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span className="font-medium">{row.name}</span>
        <span>
          <Money value={row.spent} tone={row.overBudget ? "caution" : undefined} />{" "}
          <span className="text-muted-foreground">
            / <Money value={row.budget} />
          </span>
        </span>
      </div>
      <Meter
        label={`${row.name}: spent against budget and recent average`}
        value={row.spent}
        max={row.scaleMax}
        target={row.budget}
        marker={row.average}
        tone={row.overBudget ? "caution" : "info"}
        size="sm"
      />
      <span className="text-xs text-muted-foreground">
        Average <Money value={row.average} tone={row.averageOverBudget ? "caution" : undefined} />
        {row.averageOverBudget && " · above budget most periods"}
      </span>
    </li>
  );
}

// Essentials move month to month, so one period says little: each row shows
// this period's spend with the budget tick and the recent average (ADR-082).
export function EssentialsTrend({ rows, rangeLabel }: { rows: EssentialRow[]; rangeLabel: string }) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          Essentials · this period vs the last 3
        </h2>
        <span className="text-xs text-muted-foreground">Average of {rangeLabel}</span>
      </div>
      <Legend />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <EssentialLine key={r.id} row={r} />
        ))}
      </ul>
    </section>
  );
}
