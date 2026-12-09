export const dynamic = "force-dynamic";

import { PageHeader } from "@/components/ds";
import { AddTransactionButton } from "@/components/expenses/add-transaction-button";
import { BalanceCard } from "@/components/overview/home/balance-card";
import { MonthSnapshot } from "@/components/overview/home/month-snapshot";
import { WalletsStrip } from "@/components/overview/home/wallets-strip";
import { VaultsPanel } from "@/components/overview/home/vaults-panel";
import { ObligationsPanel } from "@/components/overview/home/obligations-panel";
import { SpendingPanel } from "@/components/overview/home/spending-panel";
import { InsightsPanel } from "@/components/overview/home/insights-panel";
import { SafeToSpendPanel } from "@/components/overview/home/safe-to-spend-panel";
import { IncomeReminder } from "@/components/overview/home/income-reminder";
import { getWalletBalances } from "@/lib/queries/wallets";
import { getLoansOverview } from "@/lib/queries/loans";
import { getVaultObligations } from "@/lib/queries/vaults";
import { getMonthlyAnalysis } from "@/lib/queries/expenses";
import { getMonthSummary } from "@/lib/queries/installments";
import { getForecast } from "@/lib/queries/forecast";
import { getBills } from "@/lib/queries/bills";
import { getSafeToSpend } from "@/lib/queries/safe-to-spend";
import { getIncomePlan } from "@/lib/queries/income";
import { homeReminder } from "@/lib/income-display";
import { unpaidBills } from "@/lib/bill-display";
import { financialMonthYear, getFinancialPeriodBounds } from "@/lib/financial-period-utils";
import { periodProgress } from "@/lib/forecast-utils";
import { buildHomeInsights } from "@/lib/home-insights";
import { MONTH_NAMES } from "@/lib/format";

// Home: quick access to wallets, vaults and insights for the CURRENT
// financial month (never "last imported month" — import is deprecated).
// Layout: balance + month snapshot → safe to spend (ADR-067) → income reminder (ADR-069) → wallets → vaults + obligations →
// spending + insights. See the "Home — refreshed" design artboard.
export default async function OverviewPage() {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { month, year } = financialMonthYear(new Date(), startDay);
  const { start, end } = getFinancialPeriodBounds(month, year, startDay);
  const progress = periodProgress(new Date(), start, end);
  const monthLabel = MONTH_NAMES[month - 1];

  const [wallets, loans, obligations, analysis, installments, forecast, bills, safeToSpend, income] = await Promise.all([
    getWalletBalances(),
    getLoansOverview(),
    getVaultObligations(month, year),
    getMonthlyAnalysis(month, year),
    getMonthSummary(month, year),
    getForecast(month, year),
    getBills(month, year),
    getSafeToSpend(),
    getIncomePlan(),
  ]);

  const walletOptions = wallets.accounts.flatMap((a) => a.wallets.map((w) => ({ id: w.id, name: w.name })));
  const activeDebtors = loans.debtors.filter((d) => d.totalOwed > 0).length;
  const schedules = new Map(income.schedules.map((s) => [s.id, s]));
  const reminder = homeReminder(income.occurrences, (id) => (schedules.get(id)?.rules.length ?? 0) > 0);
  const reminderSchedule = reminder ? schedules.get(reminder.scheduleId) : undefined;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <PageHeader
        title="Overview"
        description={`${monthLabel} ${year}${progress ? ` · day ${progress.daysElapsed} of ${progress.daysInPeriod}` : ""}`}
        action={<AddTransactionButton className="max-sm:hidden" />}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <BalanceCard
          accounts={wallets.accounts}
          grandTotal={wallets.grandTotal}
          liquidityRatio={loans.liquidityRatio}
        />
        <MonthSnapshot
          data={{
            monthLabel: `${monthLabel} ${year}`,
            daysElapsed: progress?.daysElapsed ?? null,
            daysInPeriod: progress?.daysInPeriod ?? null,
            totalIncome: analysis.totalIncome,
            totalExpenses: analysis.totalExpenses,
            totalBudget: analysis.totalBudget,
            realSavings: analysis.realSavings,
            savingsRate: analysis.savingsRate,
            variableBurnRate: analysis.variableBurnRate,
            fixedActual: analysis.fixedActual,
            fixedBudget: analysis.fixedBudget,
          }}
        />
      </div>

      <SafeToSpendPanel data={safeToSpend} payBills={{ bills, walletOptions }} />
      {reminder && reminderSchedule && <IncomeReminder occurrence={reminder} schedule={reminderSchedule} />}

      <WalletsStrip accounts={wallets.accounts} />

      <div className="grid gap-4 lg:grid-cols-2">
        <VaultsPanel obligations={obligations} />
        <ObligationsPanel
          monthLabel={monthLabel}
          dueThisMonth={installments.dueThisMonth}
          totalDue={installments.totalDue}
          totalObligation={installments.totalObligation}
          inLoans={loans.inLoans}
          activeDebtors={activeDebtors}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SpendingPanel
          monthLabel={monthLabel}
          rows={analysis.categoryBreakdown}
          totalExpenses={analysis.totalExpenses}
        />
        <InsightsPanel
          insights={buildHomeInsights(analysis.categoryBreakdown, unpaidBills(bills.bills))}
          forecast={forecast}
          payBills={{ bills, walletOptions }}
        />
      </div>
    </div>
  );
}
