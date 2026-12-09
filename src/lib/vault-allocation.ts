// How a sinking-fund vault's balance is shared between the recurring
// expenses it funds (ADR-070). Pure and client-safe.
//
// The balance fills expenses one at a time, in coverage order, each up to its
// estimated amount: manual priority first (lower first), then soonest due.
// Dollars in a vault are fungible, so this is a reading of the balance, not a
// stored earmark: reordering or skipping an expense changes it at once.

import { monthsUntilDue } from "./recurring-utils";

export type CoverageItem = {
  id: string;
  name: string;
  estimatedAmount: number;
  nextDueDate: Date;
  vaultPriority: number | null;
};

export type Covered<T> = T & { covered: number };

/** Coverage order: manual priority first, then soonest due, then id (stable). */
export function compareCoverage(a: CoverageItem, b: CoverageItem): number {
  const pa = a.vaultPriority ?? Number.POSITIVE_INFINITY;
  const pb = b.vaultPriority ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa - pb;
  const da = new Date(a.nextDueDate).getTime();
  const db = new Date(b.nextDueDate).getTime();
  if (da !== db) return da - db;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Each expense with the part of `balance` it gets, in coverage order. */
export function allocateBalance<T extends CoverageItem>(balance: number, items: T[]): Covered<T>[] {
  let left = Math.max(0, balance);
  return [...items].sort(compareCoverage).map((item) => {
    const covered = Math.min(left, Math.max(0, item.estimatedAmount));
    left -= covered;
    return { ...item, covered };
  });
}

/** What this expense still needs this month: its uncovered part spread to its due date. */
export function uncoveredSetAside(
  item: Pick<CoverageItem, "estimatedAmount" | "nextDueDate"> & { covered: number },
  month: number,
  year: number,
  startDay: number = 1,
): number {
  const uncovered = Math.max(0, item.estimatedAmount - item.covered);
  return uncovered / monthsUntilDue(new Date(item.nextDueDate), month, year, startDay);
}

export type CoverageLine<T> = Covered<T> & { setAside: number };

/**
 * A sinking fund's month, read per expense. `covered` is today's share of
 * the balance. `setAside` is the monthly ask, worked out from the balance at
 * the start of the month (before this month's deposits), so depositing it
 * doesn't move the target. `stillNeeded` is what's left of those asks after
 * this month's deposits.
 */
export function vaultCoverage<T extends CoverageItem>(
  balance: number,
  depositedThisMonth: number,
  items: T[],
  period: { month: number; year: number; startDay?: number },
): { lines: CoverageLine<T>[]; stillNeeded: number } {
  const now = new Map(allocateBalance(balance, items).map((i) => [i.id, i.covered]));
  const lines = allocateBalance(balance - depositedThisMonth, items).map((i) => ({
    ...i,
    setAside: uncoveredSetAside(i, period.month, period.year, period.startDay),
    covered: now.get(i.id) ?? 0,
  }));
  const asked = lines.reduce((s, l) => s + l.setAside, 0);
  return { lines, stillNeeded: Math.max(0, asked - depositedThisMonth) };
}

export type Shortfall ={ id: string; name: string; dueDate: Date; lost: number };

/**
 * Other expenses that lose coverage if `amount` is taken out of the vault to
 * pay `payingId`. Empty when the amount fits within what that expense had.
 */
export function shortfallsAfterPaying<T extends CoverageItem>(
  balance: number,
  items: T[],
  payingId: string,
  amount: number,
): Shortfall[] {
  const before = new Map(allocateBalance(balance, items).map((i) => [i.id, i.covered]));
  const others = items.filter((i) => i.id !== payingId);
  return allocateBalance(balance - amount, others)
    .map((i) => ({ id: i.id, name: i.name, dueDate: i.nextDueDate, lost: (before.get(i.id) ?? 0) - i.covered }))
    .filter((s) => s.lost > 0.5);
}

export type FundingChunk = { categoryId: string | null; amount: number };

/**
 * Splits money going into a vault by the category of the expense it ends up
 * covering. Whatever covers no categorized expense (an expense without a
 * category, or more than all of them need) goes to `fallbackCategoryId`.
 * Chunks are merged per category, largest first; a null category means the
 * caller has nothing to record it under.
 */
export function fundingChunks<T extends CoverageItem & { appCategoryId: string | null }>(
  balance: number,
  amount: number,
  items: T[],
  fallbackCategoryId: string | null,
): FundingChunk[] {
  const before = new Map(allocateBalance(balance, items).map((i) => [i.id, i.covered]));
  const totals = new Map<string | null, number>();
  let assigned = 0;
  for (const item of allocateBalance(balance + amount, items)) {
    const gained = item.covered - (before.get(item.id) ?? 0);
    if (gained <= 0 || !item.appCategoryId) continue;
    totals.set(item.appCategoryId, (totals.get(item.appCategoryId) ?? 0) + gained);
    assigned += gained;
  }
  const rest = amount - assigned;
  if (rest > 0.5) totals.set(fallbackCategoryId, (totals.get(fallbackCategoryId) ?? 0) + rest);
  return [...totals.entries()]
    .map(([categoryId, value]) => ({ categoryId, amount: value }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * New priorities for a vault's expenses after moving `id` one step up or
 * down the current coverage order. Returns every expense's new value
 * (0-based), so the order is explicit from then on.
 */
export function reprioritize(items: CoverageItem[], id: string, direction: "up" | "down"): Map<string, number> {
  const ordered = [...items].sort(compareCoverage).map((i) => i.id);
  const at = ordered.indexOf(id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (at >= 0 && to >= 0 && to < ordered.length) [ordered[at], ordered[to]] = [ordered[to], ordered[at]];
  return new Map(ordered.map((itemId, index) => [itemId, index]));
}
