// Spending blocks (ADR-082): every spending category belongs to one block —
// Fixed, Essentials or Flexible — and Analysis judges each block its own way.
// Pure display rules, client-safe; queries load rows, these group them.

import type { SpendingBlock } from "@/generated/prisma";
import { MONTH_NAMES } from "@/lib/format";

export type { SpendingBlock };

export const BLOCK_ORDER: SpendingBlock[] = ["FIXED", "ESSENTIAL", "FLEXIBLE"];

export const BLOCK_META: Record<SpendingBlock, { label: string; description: string; dot: string }> = {
  FIXED: { label: "Fixed", description: "Paid once a month, same amount", dot: "bg-muted-foreground" },
  ESSENTIAL: { label: "Essentials", description: "Needed every month, the amount moves", dot: "bg-chart-2" },
  FLEXIBLE: { label: "Flexible", description: "Optional spending, card and debit", dot: "bg-chart-5" },
};

/** Categories created from now on start here (Settings › Categories). */
export const DEFAULT_BLOCK: SpendingBlock = "FLEXIBLE";

export function parseBlock(value: string | null | undefined): SpendingBlock | undefined {
  return BLOCK_ORDER.find((b) => b === value);
}

type BlockRow = { block: SpendingBlock | null; spent: number; budget: number };

export type BlockTotals = {
  block: SpendingBlock;
  spent: number;
  budget: number;
  /** budget − spent, floored at 0. */
  left: number;
  /** spent − budget, floored at 0. */
  over: number;
};

function totalsOf(rows: BlockRow[]) {
  return {
    spent: rows.reduce((s, r) => s + r.spent, 0),
    budget: rows.reduce((s, r) => s + r.budget, 0),
  };
}

/** Spent and budget per block, plus what sits in no block yet. */
export function summarizeBlocks(rows: BlockRow[]): { blocks: BlockTotals[]; unassigned: { spent: number; budget: number } } {
  const blocks = BLOCK_ORDER.map((block) => {
    const { spent, budget } = totalsOf(rows.filter((r) => r.block === block));
    return { block, spent, budget, left: Math.max(0, budget - spent), over: Math.max(0, spent - budget) };
  });
  return { blocks, unassigned: totalsOf(rows.filter((r) => r.block === null)) };
}

type FlexRow = { name: string; block: SpendingBlock | null; spent: number };

/** Flexible spend split into card payments and everything paid by debit. */
/** Categories of a block that went over budget (biggest overspend first) and the overspend in all. */
export function overBudgetIn(rows: (BlockRow & { name: string })[], block: SpendingBlock): { names: string[]; amount: number } {
  const over = rows
    .filter((r) => r.block === block && r.budget > 0 && r.spent > r.budget)
    .sort((a, b) => b.spent - b.budget - (a.spent - a.budget));
  return { names: over.map((r) => r.name), amount: over.reduce((s, r) => s + r.spent - r.budget, 0) };
}

export function splitFlexible(rows: FlexRow[], cardCategoryName: string) {
  const flex = rows.filter((r) => r.block === "FLEXIBLE" && r.spent > 0);
  const card = flex.filter((r) => r.name === cardCategoryName).reduce((s, r) => s + r.spent, 0);
  const debitRows = flex.filter((r) => r.name !== cardCategoryName);
  return { card, debit: debitRows.reduce((s, r) => s + r.spent, 0), debitCategories: debitRows.length };
}

/** Average spend per category over the given periods (a missing category counts as 0 that period). */
export function averageByCategory(periods: Record<string, number>[]): Record<string, number> {
  if (periods.length === 0) return {};
  const sums: Record<string, number> = {};
  for (const p of periods) for (const [k, v] of Object.entries(p)) sums[k] = (sums[k] ?? 0) + v;
  return Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, v / periods.length]));
}

export type EssentialRow = {
  id: string;
  name: string;
  spent: number;
  budget: number;
  average: number;
  /** Shared top of the row's meter: the largest of the three, with headroom. */
  scaleMax: number;
  overBudget: boolean;
  /** The 3-period average runs past the budget: the budget is too low. */
  averageOverBudget: boolean;
};

type EssentialInput = { id: string; name: string; block: SpendingBlock | null; spent: number; budget: number };

/** Essentials this period against their recent average, biggest budget first. */
export function essentialRows(rows: EssentialInput[], averages: Record<string, number>): EssentialRow[] {
  return rows
    .filter((r) => r.block === "ESSENTIAL" && (r.budget > 0 || r.spent > 0 || (averages[r.name] ?? 0) > 0))
    .map((r) => {
      const average = averages[r.name] ?? 0;
      return {
        id: r.id,
        name: r.name,
        spent: r.spent,
        budget: r.budget,
        average,
        scaleMax: Math.max(r.spent, r.budget, average) * 1.12,
        overBudget: r.spent > r.budget,
        averageOverBudget: average > r.budget,
      };
    })
    .sort((a, b) => b.budget - a.budget || b.spent - a.spent);
}

type CategoryLike = { block: SpendingBlock | null; budget: number };

/**
 * A Settings group: a block, UNSORTED (no block but a budget — needs a
 * choice) or OUTSIDE (no block, no budget: Income, Investment, unbudgeted
 * spending like Travel).
 */
export type GroupKey = SpendingBlock | "UNSORTED" | "OUTSIDE";

export type BlockGroup<T> = { key: GroupKey; categories: T[]; budget: number };

function groupKeyOf(c: CategoryLike): GroupKey {
  if (c.block) return c.block;
  return c.budget > 0 ? "UNSORTED" : "OUTSIDE";
}

const GROUP_ORDER: GroupKey[] = ["UNSORTED", ...BLOCK_ORDER, "OUTSIDE"];

/** Settings › Categories: unsorted first, then each block, then the rest; empty groups dropped. */
export function groupByBlock<T extends CategoryLike>(categories: T[]): BlockGroup<T>[] {
  return GROUP_ORDER.map((key) => {
    const inGroup = categories.filter((c) => groupKeyOf(c) === key);
    return { key, categories: inGroup, budget: inGroup.reduce((s, c) => s + c.budget, 0) };
  }).filter((g) => g.categories.length > 0);
}

export const GROUP_META: Record<"UNSORTED" | "OUTSIDE", { label: string; description: string }> = {
  UNSORTED: { label: "No block yet", description: "Has a budget but counts in no block until you pick one" },
  OUTSIDE: { label: "Outside the blocks", description: "Income, transfers and unbudgeted spending. Pick a block to count it in Analysis." },
};

export function groupLabel(key: GroupKey): { label: string; description: string } {
  return key === "UNSORTED" || key === "OUTSIDE" ? GROUP_META[key] : BLOCK_META[key];
}

type MonthRef = { month: number; year: number };

/** "Sep – Nov" for the financial months an average covers (oldest first). */
export function periodRangeLabel(from: MonthRef, to: MonthRef): string {
  const short = (m: MonthRef) => MONTH_NAMES[m.month - 1].slice(0, 3);
  return from.month === to.month && from.year === to.year ? short(from) : `${short(from)} – ${short(to)}`;
}
