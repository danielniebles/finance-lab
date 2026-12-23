import { db } from "@/lib/db";
import { addUTCDays, appToday } from "@/lib/financial-period-utils";
import { detectYearlyCosts, YEARLY_WINDOW_MONTHS, type CostRow, type YearlyCost } from "@/lib/yearly-costs";

const category = { select: { id: true, name: true, block: true, isTransfer: true } } as const;

/** Expenses of the last years with a note, in any wallet (ADR-030 category resolution). Vault moves and paid slots are left out. */
async function costRows(today: Date): Promise<CostRow[]> {
  const rows = await db.transaction.findMany({
    where: {
      date: { gte: addUTCDays(today, -Math.round(YEARLY_WINDOW_MONTHS * 30.44)) },
      amount: { lt: 0 },
      isTransfer: false,
      note: { not: null },
      vaultEntry: { is: null },
      installmentPayments: { none: {} },
    },
    select: {
      date: true,
      amount: true,
      note: true,
      appCategory: category,
      moneyLoverCategory: { select: { mapping: { select: { appCategory: category } } } },
    },
  });
  return rows.flatMap((r) => {
    const cat = r.appCategory ?? r.moneyLoverCategory?.mapping?.appCategory ?? null;
    if (!cat || cat.isTransfer) return [];
    return [{ date: r.date, amount: -r.amount, categoryId: cat.id, category: cat.name, block: cat.block, note: r.note }];
  });
}

/** Every yearly or half-yearly cost found, planned or not (queries/cost-plan sorts them out). */
export async function detectAllYearlyCosts(): Promise<YearlyCost[]> {
  const today = appToday();
  return detectYearlyCosts(await costRows(today), today);
}
