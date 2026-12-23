import { ColorDot, Money } from "@/components/ds";
import { linePercents, SPLIT_KIND_LABELS, splitAmounts } from "@/lib/income-display";
import type { IncomeRuleRow } from "@/lib/queries/income";
import { cn } from "@/lib/utils";

/** Chart series for split lines, in rule order; the free rest is the meter track. */
export const SPLIT_SERIES = ["bg-chart-1", "bg-chart-2", "bg-chart-5", "bg-chart-3", "bg-chart-6", "bg-chart-7", "bg-chart-8", "bg-chart-4"];

export function seriesClass(i: number): string {
  return SPLIT_SERIES[i % SPLIT_SERIES.length];
}

/** "Vault · 5%", "Payment · Family". */
export function ruleSub(r: IncomeRuleRow): string {
  return `${SPLIT_KIND_LABELS[r.kind]} · ${r.kind === "payment" ? (r.categoryName ?? "No category") : `${r.percent}%`}`;
}

/** Proportional bar of a split of `amount`: one segment per line, then what stays free. */
export function SplitBar({ rules, amount, className }: { rules: IncomeRuleRow[]; amount: number; className?: string }) {
  const percents = linePercents(amount, rules);
  const free = Math.max(0, Math.round((100 - percents.reduce((s, p) => s + p, 0)) * 10) / 10);
  return (
    <div
      role="img"
      aria-label={`Split: ${percents.map((p) => `${p}%`).join(", ")}${free > 0 ? `, ${free}% free` : ""}`}
      className={cn("flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-meter-track", className)}
    >
      {percents.map((p, i) => (
        <div key={i} className={seriesClass(i)} style={{ flexGrow: p }} />
      ))}
      {free > 0 && <div className="bg-meter-track" style={{ flexGrow: free }} />}
    </div>
  );
}

/** The planned legs of a split for `amount`, plus the free rest. */
export function SplitLegs({ rules, amount, walletName }: { rules: IncomeRuleRow[]; amount: number; walletName: string }) {
  const { amounts, free } = splitAmounts(amount, rules);
  return (
    <ul className="flex flex-col">
      {rules.map((r, i) => (
        <li key={r.id} className="grid min-h-11 grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 py-2 first:border-t-0">
          <span aria-hidden className={cn("size-2.5 rounded-sm", seriesClass(i))} />
          <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium">
              {r.targetName}
              <ColorDot color={r.color} className="size-1.5" />
            </span>
            <span className="text-xs text-muted-foreground">
              {ruleSub(r)}
            </span>
          </span>
          <Money value={amounts[i]} className="text-sm" />
        </li>
      ))}
      <li className="grid min-h-11 grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-border py-2">
        <span aria-hidden className="size-2.5 rounded-sm bg-meter-track" />
        <span className="text-sm text-muted-foreground">Free · stays in {walletName}</span>
        <Money value={free} className="text-sm text-muted-foreground" />
      </li>
    </ul>
  );
}
