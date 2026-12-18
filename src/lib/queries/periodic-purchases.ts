import { db } from "@/lib/db";
import { addUTCDays, appToday } from "@/lib/financial-period-utils";
import {
  detectPeriodicPurchases,
  PERIODIC_BUDGET_ITEM,
  PERIODIC_VAULT,
  purchaseOf,
  rowForBlock,
  WINDOW_MONTHS,
  type PeriodicPurchase,
  type PurchaseRow,
} from "@/lib/periodic-purchases";

const category = { select: { id: true, name: true, block: true, isTransfer: true } } as const;

/** Essentials and tagged Fixed spending over the last 12 months, in any wallet (ADR-030 category resolution). */
async function purchaseRows(today: Date): Promise<PurchaseRow[]> {
  const rows = await db.transaction.findMany({
    where: { date: { gte: addUTCDays(today, -Math.round(WINDOW_MONTHS * 30.44)) }, amount: { lt: 0 }, isTransfer: false },
    select: {
      date: true,
      amount: true,
      note: true,
      tags: { select: { name: true }, orderBy: { name: "asc" } },
      appCategory: category,
      moneyLoverCategory: { select: { mapping: { select: { appCategory: category } } } },
    },
  });
  return rows.flatMap((r) => {
    const cat = r.appCategory ?? r.moneyLoverCategory?.mapping?.appCategory ?? null;
    if (!cat || cat.isTransfer) return [];
    const row = rowForBlock(cat.block, { date: r.date, amount: -r.amount, categoryId: cat.id, category: cat.name, tags: r.tags.map((t) => t.name), note: r.note });
    return row ? [row] : [];
  });
}

/** Keys of the purchases the periodic vault already holds, by name and category. */
function keysInVault(expenses: { name: string; appCategoryId: string | null }[]): Set<string> {
  return new Set(
    expenses.flatMap((e) => {
      if (!e.appCategoryId) return [];
      const asNote = purchaseOf({ categoryId: e.appCategoryId, tags: [], note: e.name });
      const asTag = purchaseOf({ categoryId: e.appCategoryId, tags: [e.name.replace(/\s+/g, "-")], note: null });
      return [asNote?.key, asTag?.key].filter((k): k is string => !!k);
    }),
  );
}

export type PeriodicPurchases = {
  /** Detected, not dismissed, not in the vault yet. */
  suggested: PeriodicPurchase[];
  dismissed: PeriodicPurchase[];
  /** The periodic vault, when it exists. */
  vault: { id: string; purchases: number; monthly: number } | null;
  /** Σ budget items per category id. */
  budgets: Map<string, number>;
  categories: string[];
};

/** Keys budget items already name (subscriptions), so they aren't suggested. */
async function budgetedKeys(): Promise<Set<string>> {
  const items = await db.budgetItem.findMany({ where: { name: { not: PERIODIC_BUDGET_ITEM } }, select: { name: true, appCategoryId: true } });
  return new Set(items.flatMap((i) => purchaseOf({ categoryId: i.appCategoryId, tags: [], note: i.name })?.key ?? []));
}

/** Detection only; every purchase found, for the action to re-check what it's given. */
export async function detectAllPeriodicPurchases(): Promise<PeriodicPurchase[]> {
  const today = appToday();
  const [rows, budgeted] = await Promise.all([purchaseRows(today), budgetedKeys()]);
  return detectPeriodicPurchases(rows, today, budgeted);
}

export async function getPeriodicPurchases(): Promise<PeriodicPurchases> {
  const [found, dismissals, vault, budgetItems] = await Promise.all([
    detectAllPeriodicPurchases(),
    db.periodicPurchaseDismissal.findMany({ select: { key: true } }),
    // An archived vault holds nothing: its purchases are suggested again.
    db.vault.findFirst({
      where: { name: PERIODIC_VAULT, archivedAt: null },
      select: { id: true, recurringExpenses: { where: { active: true }, select: { name: true, appCategoryId: true, estimatedAmount: true, cadenceMonths: true } } },
    }),
    db.budgetItem.groupBy({ by: ["appCategoryId"], _sum: { amount: true } }),
  ]);
  const dismissed = new Set(dismissals.map((d) => d.key));
  const held = keysInVault(vault?.recurringExpenses ?? []);
  const open = found.filter((p) => !held.has(p.key));
  const suggested = open.filter((p) => !dismissed.has(p.key));
  return {
    suggested,
    dismissed: open.filter((p) => dismissed.has(p.key)),
    vault: vault && {
      id: vault.id,
      purchases: vault.recurringExpenses.length,
      monthly: Math.round(vault.recurringExpenses.reduce((s, e) => s + e.estimatedAmount / Math.max(e.cadenceMonths, 1), 0)),
    },
    budgets: new Map(budgetItems.map((b) => [b.appCategoryId, b._sum.amount ?? 0])),
    categories: [...new Set(open.map((p) => p.category))],
  };
}
