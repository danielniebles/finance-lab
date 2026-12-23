import { getFinancialPeriodBounds } from "@/lib/financial-period-utils";
import { shiftMonth } from "@/lib/period-comparison-utils";
import { loadFlows } from "@/lib/queries/period-comparison";
import { averageByCategory } from "@/lib/spending-blocks";
import { db } from "@/lib/db";
import { getAllInstallments, paymentDate } from "@/lib/queries/installments";
import { computeMonthSummary } from "@/lib/installment-utils";
import { isForDebtor } from "@/lib/installment-display";
import type { NextSlot } from "@/lib/block-plan";

export type CardCutoff = { name: string; closingDay: number; dueDay: number };

/** How many earlier periods Essentials are judged against (ADR-082). */
export const AVERAGE_PERIODS = 3;

/**
 * Average spend per category name over the AVERAGE_PERIODS financial periods
 * before (month, year), for one wallet or all. Transfers are never spending.
 */
export async function getCategoryAverages(month: number, year: number, walletId?: string) {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const periods = Array.from({ length: AVERAGE_PERIODS }, (_, i) => shiftMonth(month, year, -(i + 1)));
  const spendByPeriod = await Promise.all(
    periods.map(async (p) => {
      const { start, end } = getFinancialPeriodBounds(p.month, p.year, startDay);
      const flows = await loadFlows(start, end, walletId);
      const spend: Record<string, number> = {};
      for (const f of flows) {
        if ((f.amount >= 0 && !f.isRefund) || f.isTransfer || !f.category) continue;
        spend[f.category] = (spend[f.category] ?? 0) - f.amount;
      }
      return spend;
    }),
  );
  const oldest = periods[periods.length - 1];
  return { averages: averageByCategory(spendByPeriod), from: oldest, to: periods[0] };
}

/**
 * Installment slots due in the period after (month, year) — the same calendar
 * month rule as Installments and Safe to spend — and every card with its
 * statement days, for "Flexible · next period".
 */
export async function getFlexibleNextInputs(month: number, year: number): Promise<{ slots: NextSlot[]; cards: CardCutoff[] }> {
  const next = shiftMonth(month, year, 1);
  const [installments, cards] = await Promise.all([
    getAllInstallments(),
    db.creditCard.findMany({
      where: { billingClosingDay: { not: null }, paymentDueDay: { not: null } },
      orderBy: { name: "asc" },
      select: { name: true, billingClosingDay: true, paymentDueDay: true },
    }),
  ]);
  const { dueThisMonth } = computeMonthSummary(next.month, next.year, installments);
  const nextIndex = next.year * 12 + next.month - 1;
  const slots = dueThisMonth.map((d) => {
    const last = paymentDate(d.installment.startDate, d.installment.numInstallments);
    return {
      description: d.installment.description,
      amount: d.amount,
      forDebtor: isForDebtor(d.installment),
      slotsAfter: last.getFullYear() * 12 + last.getMonth() - nextIndex,
    };
  });
  return {
    slots,
    cards: cards.map((c) => ({ name: c.name, closingDay: c.billingClosingDay as number, dueDay: c.paymentDueDay as number })),
  };
}
