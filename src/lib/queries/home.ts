import { db } from "@/lib/db";
import { byDateBefore, planGroups, shareByDate, usualCapacity, pace, totals, type CostPlan, type DatedCost, type Horizons, type Pace } from "@/lib/cost-plan";
import { appToday, getFinancialPeriodBounds } from "@/lib/financial-period-utils";
import { biggestBudgetGap, comingUp, COMING_UP_DAYS, slotLines, type BudgetGap } from "@/lib/home-plan";
import { addMonthsClamped, type IncomeOccurrence } from "@/lib/income-display";
import { getBills } from "@/lib/queries/bills";
import { getMonthSummary } from "@/lib/queries/installments";
import type { Leftover } from "@/lib/queries/leftover";
import { getTrends, type TrendsData } from "@/lib/queries/trends";
import { shiftMonth } from "@/lib/trend-utils";

const MONTHS = 6;

async function budgetGap({ categoryTrends, months }: TrendsData): Promise<BudgetGap | null> {
  const [essentials, kept] = await Promise.all([
    db.appCategory.findMany({ where: { block: "ESSENTIAL" }, select: { id: true } }),
    db.periodicPurchaseDismissal.findMany({ where: { key: { startsWith: "budget:" } }, select: { key: true } }),
  ]);
  const ids = new Set(essentials.map((c) => c.id));
  return biggestBudgetGap(
    categoryTrends.filter((c) => ids.has(c.id)),
    months.map((m) => m.label.split(" ")[0]),
    new Set(kept.map((k) => k.key)),
  );
}

/** The last complete months, read once: the budget that's too low, and what a usual month leaves. */
export async function getHomeMonths(): Promise<{ gap: BudgetGap | null; capacity: number | null }> {
  const trends = await getTrends(MONTHS);
  const budget = trends.categoryTrends.reduce((s, c) => s + c.budget, 0);
  const incomes = trends.months.filter((m) => !m.inProgress && m.income > 0).map((m) => m.income);
  return { gap: await budgetGap(trends), capacity: usualCapacity(incomes, budget) };
}

export type KnownCosts = { total: number; saved: number; missing: number; pace: Pace; horizons: Horizons };

/** Costs due before the next prima: what's saved, and whether the rest still fits in the month ends left. */
export function knownCosts(plan: CostPlan, periodEnd: Date, capacity: number | null): KnownCosts & { dated: DatedCost[] } {
  const { now, horizons } = planGroups(plan, appToday());
  const paydays: Date[] = [];
  for (let i = 0; ; i++) {
    const day = addMonthsClamped(periodEnd, i);
    if (day >= horizons.next) break;
    paydays.push(day);
  }
  return { ...totals(now), pace: pace(now, paydays, horizons.next, capacity), horizons, dated: now };
}

/** Costs the leftover would cover in full, so the to-do list doesn't ask for them too. */
export function coveredBy(leftover: Leftover | null, dated: DatedCost[]): Set<string> {
  if (!leftover) return new Set();
  const { byCost } = shareByDate(leftover.movable, dated);
  const first = new Map<string, number>();
  for (const d of dated) if (!first.has(d.cost.id)) first.set(d.cost.id, d.cost.amount - d.covered);
  return new Set([...byCost].filter(([id, amount]) => amount + 1 >= (first.get(id) ?? Infinity)).map(([id]) => id));
}

/** The next 30 days: income, the month that opens, and the costs due. */
export async function getComingUp({
  month,
  year,
  periodEnd,
  occurrences,
  plan,
}: {
  month: number;
  year: number;
  periodEnd: Date;
  occurrences: IncomeOccurrence[];
  plan: CostPlan;
}) {
  const next = shiftMonth({ month, year }, 1);
  const today = appToday();
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { end } = getFinancialPeriodBounds(next.month, next.year, startDay);
  const [bills, installments] = await Promise.all([getBills(next.month, next.year), getMonthSummary(next.month, next.year)]);
  return comingUp({
    occurrences,
    today,
    next: {
      ...next,
      startsOn: periodEnd,
      endsOn: new Date(end.getTime() - 86_400_000),
      bills: bills.bills.filter((b) => !b.paid).map((b) => ({ key: b.id, name: b.name, amount: b.budget })),
      ...slotLines(installments.dueThisMonth),
    },
    costs: byDateBefore(plan, new Date(today.getTime() + (COMING_UP_DAYS + 1) * 86_400_000)),
  });
}
