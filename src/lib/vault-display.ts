// Display helpers for the Vaults page — pure and client-safe (type-only
// imports), so the urgency ordering and "next due" lookup are unit-testable.

import type { VaultWithMetrics } from "@/lib/queries/vaults";
import type { LastRecurringPayment, RecurringExpenseRow } from "@/lib/queries/recurring";
import { monthsLeft, type VaultPeriod, type VaultStatus } from "@/lib/vault-utils";
import { compareCoverage } from "@/lib/vault-allocation";

/**
 * What's still missing for this month. RECURRING's requiredThisMonth is
 * already netted against the vault balance (which includes this month's
 * contributions), so subtracting contributedThisMonth again would
 * double-count it; other goal types are netted here.
 */
export function stillNeededThisMonth(
  v: Pick<VaultWithMetrics, "goalType" | "requiredThisMonth" | "contributedThisMonth">,
): number {
  return v.goalType === "RECURRING"
    ? v.requiredThisMonth
    : Math.max(0, v.requiredThisMonth - v.contributedThisMonth);
}

const STATUS_RANK: Record<VaultStatus, number> = {
  Overdue: 0,
  Behind: 1,
  Underfunded: 1,
  "On track": 2,
  Open: 3,
  Met: 4,
};

/** Most urgent first: status, then mandatory before leisure, then amount still needed. */
export function sortVaultsByUrgency(vaults: VaultWithMetrics[]): VaultWithMetrics[] {
  return [...vaults].sort(
    (a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      Number(b.kind === "MANDATORY") - Number(a.kind === "MANDATORY") ||
      stillNeededThisMonth(b) - stillNeededThisMonth(a),
  );
}

export type NextDue = { name: string; date: Date };

/** The soonest recurring expense each vault funds, keyed by vault id. */
export function nextDueByVault(items: RecurringExpenseRow[]): Map<string, NextDue> {
  const out = new Map<string, NextDue>();
  for (const item of items) {
    if (!item.fundingVaultId) continue;
    const date = new Date(item.nextDueDate);
    const current = out.get(item.fundingVaultId);
    if (!current || date < current.date) out.set(item.fundingVaultId, { name: item.name, date });
  }
  return out;
}

/** Whole days from `from` to `to` (calendar days, ignoring time of day). */
export function daysUntil(to: Date, from: Date = new Date()): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86_400_000);
}

export function cadenceLabel(months: number): string {
  switch (months) {
    case 1:
      return "Monthly";
    case 3:
      return "Quarterly";
    case 6:
      return "Semiannual";
    case 12:
      return "Annual";
    default:
      return `Every ${months} months`;
  }
}

/** A vault that still needs action this month (money missing or behind schedule). */
export function needsMoney(v: VaultWithMetrics): boolean {
  return (
    v.status === "Overdue" ||
    v.status === "Behind" ||
    v.status === "Underfunded" ||
    stillNeededThisMonth(v) > 0
  );
}

/**
 * Form preview for a deadline vault: what's left to save (target minus what
 * the vault already holds), spread evenly over the months up to the
 * deadline, this month included. Same rule as computeVaultMetrics.
 */
export function deadlinePlan(
  target: number,
  balance: number,
  deadline: Date,
  period: VaultPeriod,
): { remaining: number; months: number; perMonth: number } {
  const remaining = Math.max(0, target - balance);
  const months = monthsLeft(deadline, period);
  return { remaining, months, perMonth: remaining / months };
}

/** True when a vault funds two or more expenses, so its coverage split is worth showing. */
export function showsCoverage(v: Pick<VaultWithMetrics, "goalType" | "coverage">): boolean {
  return v.goalType === "RECURRING" && v.coverage.length > 1;
}

/** Expenses that share a vault with `item`, `item` included (empty without a vault). */
export function vaultSiblings(items: RecurringExpenseRow[], item: RecurringExpenseRow): RecurringExpenseRow[] {
  return item.fundingVaultId ? items.filter((i) => i.fundingVaultId === item.fundingVaultId) : [];
}

/** 1-based place in the vault's coverage order and how many share it. */
export function coveragePlace(items: RecurringExpenseRow[], item: RecurringExpenseRow): { place: number; of: number } {
  const siblings = [...vaultSiblings(items, item)].sort(compareCoverage);
  return { place: siblings.findIndex((i) => i.id === item.id) + 1, of: siblings.length };
}

/**
 * Words for an expense's latest Pay / Skip and for undoing it. A skip is a
 * 0 payment. `refund`: what Undo gives back — "vault" (the amount returns to
 * its envelope; the component renders it with <Money>), "none" for a skip,
 * "outside" when it wasn't paid from a vault.
 */
export function lastPaymentCopy(
  p: LastRecurringPayment,
  hasVault: boolean,
): { title: string; action: string; refund: "vault" | "none" | "outside" } {
  if (p.amount === 0) return { title: "Skipped", action: "Undo skip", refund: "none" };
  return { title: "Last paid", action: "Undo payment", refund: p.fromVault && hasVault ? "vault" : "outside" };
}
