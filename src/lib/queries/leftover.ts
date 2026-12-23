import { db } from "@/lib/db";
import { addUTCDays, currentFinancialMonth, getFinancialPeriodBounds } from "@/lib/financial-period-utils";
import { LEFTOVER_DAYS, movableNow, reserveFrom, RESERVE_PERIODS } from "@/lib/leftover";
import { CARD_PAYMENT_CATEGORY, spendingWalletsNow, type SafeToSpendResult } from "@/lib/queries/safe-to-spend";
import type { CommitmentKind } from "@/lib/safe-to-spend-display";
import { shiftMonth } from "@/lib/trend-utils";

export type Leftover = {
  /** What can be moved, in whole steps. */
  movable: number;
  wallet: { id: string; name: string; balance: number };
  /** Still to pay from the wallet before payday. */
  committed: number;
  reserve: number;
  payday: Date;
};

/** What has a date before payday. Essentials and everyday spending are in the reserve. */
const TO_PAY: CommitmentKind[] = ["bill", "installment", "card", "recurring"];

/** The last `days` days of each past period. */
function closingWindows(days: number): { start: Date; end: Date }[] {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const current = currentFinancialMonth(startDay);
  return Array.from({ length: RESERVE_PERIODS }, (_, i) => {
    const { month, year } = shiftMonth(current, -(i + 1));
    const { end } = getFinancialPeriodBounds(month, year, startDay);
    return { start: addUTCDays(end, -days), end };
  });
}

/**
 * Everyday spending from the spending wallets in the same closing days of the
 * past periods: no Fixed, card payments, bills, installments, loans, transfers
 * or vault moves. Periods before the wallets' first row are left out.
 */
async function closingSpend(walletIds: string[], days: number): Promise<number[]> {
  const windows = closingWindows(days);
  const [rows, first] = await Promise.all([
    db.transaction.findMany({
      where: {
        walletId: { in: walletIds },
        amount: { lt: 0 },
        isTransfer: false,
        budgetItemId: null,
        vaultEntry: { is: null },
        loan: { is: null },
        loanPayments: { none: {} },
        installmentPayments: { none: {} },
        AND: [
          { OR: windows.map((w) => ({ date: { gte: w.start, lt: w.end } })) },
          { OR: [{ appCategoryId: null }, { appCategory: { name: { not: CARD_PAYMENT_CATEGORY }, OR: [{ block: null }, { block: { not: "FIXED" } }] } }] },
        ],
      },
      select: { date: true, amount: true },
    }),
    db.transaction.findFirst({ where: { walletId: { in: walletIds } }, orderBy: { date: "asc" }, select: { date: true } }),
  ]);
  return windows
    .filter((w) => first !== null && first.date <= w.start)
    .map((w) => rows.filter((r) => r.date >= w.start && r.date < w.end).reduce((s, r) => s - r.amount, 0));
}

/** What's left over this month (ADR-093); null outside the last days or when there's nothing to move. */
export async function getLeftover(safe: SafeToSpendResult): Promise<Leftover | null> {
  if (safe.daysLeft > LEFTOVER_DAYS) return null;
  const { spendingWallets } = await spendingWalletsNow();
  if (spendingWallets.length === 0) return null;
  const reserve = reserveFrom(await closingSpend(spendingWallets.map((w) => w.id), safe.daysLeft));
  const committed = safe.groups.filter((g) => TO_PAY.includes(g.kind)).reduce((s, g) => s + g.total, 0);
  // The money leaves the fullest spending wallet, so it can't be more than it holds.
  const wallet = spendingWallets.reduce((a, b) => (b.balance > a.balance ? b : a));
  const movable = movableNow({ daysLeft: safe.daysLeft, balance: Math.min(wallet.balance, safe.base), committed, reserve });
  return reserve !== null && movable > 0 ? { movable, wallet, committed, reserve, payday: safe.periodEnd } : null;
}
