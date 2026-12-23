export const dynamic = "force-dynamic";

import { PageHeader } from "@/components/ds";
import { AddTransactionButton } from "@/components/expenses/add-transaction-button";
import { BalanceCard } from "@/components/overview/home/balance-card";
import { ComingUpCard } from "@/components/overview/home/coming-up";
import { HomeTodos } from "@/components/overview/home/home-todos";
import { LandedSplitCard } from "@/components/overview/home/income-cards";
import { IncomeReminder } from "@/components/overview/home/income-reminder";
import { KnownCostsCard } from "@/components/overview/home/known-costs-card";
import { LeftoverCard } from "@/components/overview/home/leftover-card";
import { SafeToSpendPanel } from "@/components/overview/home/safe-to-spend-panel";
import { getWalletBalances } from "@/lib/queries/wallets";
import { getLoansOverview } from "@/lib/queries/loans";
import { getVaultObligations, getVaults } from "@/lib/queries/vaults";
import { getMonthSummary } from "@/lib/queries/installments";
import { getBills } from "@/lib/queries/bills";
import { getCostReview } from "@/lib/queries/cost-plan";
import { coveredBy, getComingUp, getHomeMonths, knownCosts } from "@/lib/queries/home";
import { getLeftover } from "@/lib/queries/leftover";
import { getSafeToSpend } from "@/lib/queries/safe-to-spend";
import { getIncomePlan, type IncomePlan } from "@/lib/queries/income";
import { getRecurringExpenses } from "@/lib/queries/recurring";
import { COSTS_SECTION_ID, horizonLabel } from "@/lib/cost-plan-display";
import { homeReminder } from "@/lib/income-display";
import { homeTodos, vaultsFundedSoon } from "@/lib/home-plan";
import { plannedSaving } from "@/lib/safe-to-spend-display";
import { unpaidBills } from "@/lib/bill-display";
import { appToday, currentFinancialMonth, getFinancialPeriodBounds } from "@/lib/financial-period-utils";
import { periodProgress } from "@/lib/forecast-utils";
import { MONTH_NAMES } from "@/lib/format";
import { cn } from "@/lib/utils";

/** An income that needs the user: a card when its plan waits for approval, a slim band when it's late. */
function PendingIncome({ plan }: { plan: IncomePlan }) {
  const schedules = new Map(plan.schedules.map((s) => [s.id, s]));
  const next = homeReminder(plan.occurrences, (id) => (schedules.get(id)?.rules.length ?? 0) > 0);
  const schedule = next ? schedules.get(next.scheduleId) : undefined;
  if (!next || !schedule) return null;
  if (next.status === "landed") return <LandedSplitCard occurrence={next} schedule={schedule} costPlan={plan.costPlan} />;
  return <IncomeReminder occurrence={next} schedule={schedule} />;
}

// Home (ADR-092, ADR-093): what you have, what's safe to spend, what to do
// with what's left over, what needs you now, and what's coming. Readings
// without an action live in Expenses, Trends, Vaults, Installments and Loans.
export default async function OverviewPage() {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { month, year } = currentFinancialMonth(startDay);
  const { start, end } = getFinancialPeriodBounds(month, year, startDay);
  const progress = periodProgress(new Date(), start, end);
  const monthLabel = MONTH_NAMES[month - 1];

  const [wallets, loans, obligations, vaults, recurring, installments, bills, safeToSpend, income, review, months] = await Promise.all([
    getWalletBalances(),
    getLoansOverview(),
    getVaultObligations(month, year),
    getVaults(),
    getRecurringExpenses(month, year),
    getMonthSummary(month, year),
    getBills(month, year),
    getSafeToSpend(),
    getIncomePlan(),
    getCostReview(),
    getHomeMonths(),
  ]);
  const [leftover, coming] = await Promise.all([
    getLeftover(safeToSpend),
    getComingUp({ month, year, periodEnd: end, occurrences: income.occurrences, plan: review.plan }),
  ]);

  const { dated, ...known } = knownCosts(review.plan, end, months.capacity);
  const payBills = { bills, walletOptions: wallets.accounts.flatMap((a) => a.wallets.map((w) => ({ id: w.id, name: w.name }))) };
  const plannedToSave = plannedSaving(safeToSpend.savings);
  const planHref = `/expenses?view=analysis&analysis=blocks#${COSTS_SECTION_ID}`;
  const todos = homeTodos({
    installments: installments.dueThisMonth,
    bills: unpaidBills(bills.bills),
    recurring: recurring.items,
    vaults: obligations.vaults,
    fundedSoon: vaultsFundedSoon(income, end),
    coveredByLeftover: coveredBy(leftover, dated),
    budgetGap: months.gap,
    toPlan: review.toPlan,
    today: appToday(),
  });

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 sm:gap-6">
      <PageHeader
        title="Overview"
        description={`${monthLabel} ${year}${progress ? ` · day ${progress.daysElapsed} of ${progress.daysInPeriod}` : ""}`}
        action={<AddTransactionButton className="max-sm:hidden" />}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <BalanceCard accounts={wallets.accounts} grandTotal={wallets.grandTotal} liquidityRatio={loans.liquidityRatio} />
        <SafeToSpendPanel data={safeToSpend} payBills={payBills} />
      </div>

      <PendingIncome plan={income} />

      <div className={cn("grid gap-4", leftover && "lg:grid-cols-2")}>
        {leftover && (
          <LeftoverCard leftover={leftover} dated={dated} until={horizonLabel(known.horizons.next, known.horizons.hasPrima)} savings={review.plan.savings} />
        )}
        <HomeTodos
          todos={todos}
          payBills={payBills}
          recurring={recurring.items}
          recurringVaults={vaults.filter((v) => v.goalType === "RECURRING")}
          budgetGap={months.gap}
          review={{ ...review, plannedToSave }}
          planHref={planHref}
        />
      </div>

      <KnownCostsCard data={known} planHref={planHref} />
      <ComingUpCard data={coming} />
    </div>
  );
}
