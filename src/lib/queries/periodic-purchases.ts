import { db } from "@/lib/db";
import { addUTCDays, appToday } from "@/lib/financial-period-utils";
import {
  detectPeriodicPurchases,
  PERIODIC_BUDGET_ITEM,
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

/** Keys budget items already name (subscriptions), so they aren't suggested. */
async function budgetedKeys(): Promise<Set<string>> {
  const items = await db.budgetItem.findMany({ where: { name: { not: PERIODIC_BUDGET_ITEM } }, select: { name: true, appCategoryId: true } });
  return new Set(items.flatMap((i) => purchaseOf({ categoryId: i.appCategoryId, tags: [], note: i.name })?.key ?? []));
}

/** Every purchase found, planned or not (queries/cost-plan sorts them out). */
export async function detectAllPeriodicPurchases(): Promise<PeriodicPurchase[]> {
  const today = appToday();
  const [rows, budgeted] = await Promise.all([purchaseRows(today), budgetedKeys()]);
  return detectPeriodicPurchases(rows, today, budgeted);
}
