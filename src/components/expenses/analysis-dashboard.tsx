import Link from "next/link";
import { ArrowRightIcon, CloseIcon } from "@/lib/icons";
import { getMonthlyAnalysis } from "@/lib/queries/expenses";
import { appToday, getFinancialPeriodBounds } from "@/lib/financial-period-utils";
import { periodProgress } from "@/lib/forecast-utils";
import { buildHomeInsights } from "@/lib/home-insights";
import { unpaidBills } from "@/lib/bill-display";
import { getBills, type BillsForMonth } from "@/lib/queries/bills";
import { getCategoryAverages, getFlexibleNextInputs } from "@/lib/queries/spending-blocks";
import { cardLandings, ENDING_WINDOW, flexibleNext, periodPlan, planCheck } from "@/lib/block-plan";
import { PlanCheckCard } from "@/components/expenses/analysis/plan-check";
import { PeriodicPurchasesCard } from "@/components/expenses/analysis/periodic-purchases";
import { getPeriodicPurchases } from "@/lib/queries/periodic-purchases";
import { shiftMonth } from "@/lib/period-comparison-utils";
import { MONTH_NAMES } from "@/lib/format";
import { PlanHero } from "@/components/expenses/analysis/plan-hero";
import { FlexibleNextCard } from "@/components/expenses/analysis/flexible-next";
import { CARD_PAYMENT_CATEGORY, getSafeToSpend, type SafeToSpendResult } from "@/lib/queries/safe-to-spend";
import { BLOCK_META, essentialRows, overBudgetIn, periodRangeLabel, splitFlexible, summarizeBlocks, type BlockTotals, type SpendingBlock } from "@/lib/spending-blocks";
import { Money, SectionHeader } from "@/components/ds";
import type { WalletOption } from "@/components/shared/wallet-select";
import { CategoryBreakdownTable } from "@/components/expenses/category-breakdown-table";
import { AttentionCards } from "@/components/expenses/analysis/attention-cards";
import { BlockCard, type BlockDetail } from "@/components/expenses/analysis/block-card";
import { EssentialsTrend } from "@/components/expenses/analysis/essentials-trend";
import { SavingsHero } from "@/components/expenses/analysis/savings-hero";
import { AnalysisViewTabs, type AnalysisView } from "@/components/expenses/analysis/analysis-view-tabs";
import type { ExpensesSearchParams } from "@/lib/build-expenses-url";

type Props = {
  month: number;
  year: number;
  walletId?: string;
  view: AnalysisView;
  block?: SpendingBlock;
  walletOptions: WalletOption[];
  currentParams: ExpensesSearchParams;
};

// Categories view (the default): a block card narrows the table to its block
// (?block=…); clicking it again, or the chip, clears it. Keeps month, year and wallet.
function buildAnalysisUrl(month: number, year: number, walletId?: string, block?: SpendingBlock): string {
  const params = new URLSearchParams({ view: "analysis", month: String(month), year: String(year) });
  if (walletId) params.set("walletId", walletId);
  if (block) params.set("block", block);
  return `/expenses?${params.toString()}`;
}

function BlockFilterChip({ block, clearHref }: { block: SpendingBlock; clearHref: string }) {
  return (
    <div className="flex w-fit items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 py-1 pl-3 pr-1.5 text-xs font-medium text-primary">
      {BLOCK_META[block].label} only
      <Link
        href={clearHref}
        aria-label="Clear filter"
        className="flex size-4.5 items-center justify-center rounded-full transition-colors hover:bg-primary/20"
      >
        <CloseIcon className="size-3.5" />
      </Link>
    </div>
  );
}

type Analysis = Awaited<ReturnType<typeof getMonthlyAnalysis>>;
type Row = Analysis["categoryBreakdown"][number];

function periodDays(month: number, year: number) {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { start, end } = getFinancialPeriodBounds(month, year, startDay);
  const progress = periodProgress(new Date(), start, end);
  return { daysElapsed: progress?.daysElapsed ?? null, daysInPeriod: progress?.daysInPeriod ?? null };
}

type Loaded = { data: Analysis; bills: BillsForMonth };

type UrlProps = { month: number; year: number; walletId?: string; block?: SpendingBlock };

const dash = <span className="text-muted-foreground">—</span>;

function fixedDetails(totals: BlockTotals, bills: BillsForMonth): BlockDetail[] {
  const paid = bills.bills.filter((b) => b.paid).length;
  const details: BlockDetail[] = [{ label: "Bills paid", value: `${paid} of ${bills.bills.length}` }];
  if (totals.over > 0) details.push({ label: "Over budget", value: <Money value={totals.over} tone="caution" /> });
  return details;
}

function essentialDetails(rows: Row[]): BlockDetail[] {
  const over = overBudgetIn(rows, "ESSENTIAL");
  if (over.names.length === 0) return [{ label: "Every category within budget", value: dash }];
  return [{ label: `Over · ${over.names.join(", ")}`, value: <Money value={over.amount} tone="caution" /> }];
}

function flexibleDetails(rows: Row[]): BlockDetail[] {
  const { card, debit, debitCategories } = splitFlexible(rows, CARD_PAYMENT_CATEGORY);
  return [
    { label: "Card payments", value: <Money value={card} />, dot: "bg-chart-5" },
    { label: `Debit · ${debitCategories} ${debitCategories === 1 ? "category" : "categories"}`, value: <Money value={debit} />, dot: "bg-chart-5/50" },
  ];
}

function BlockCards({ data, bills, month, year, walletId, block }: UrlProps & Loaded) {
  const rows = data.categoryBreakdown;
  const { blocks } = summarizeBlocks(rows);
  const toggle = (b: SpendingBlock) => buildAnalysisUrl(month, year, walletId, block === b ? undefined : b);
  const details: Record<SpendingBlock, BlockDetail[]> = {
    FIXED: fixedDetails(blocks[0], bills),
    ESSENTIAL: essentialDetails(rows),
    FLEXIBLE: flexibleDetails(rows),
  };
  return (
    <section aria-label="By block" className="flex flex-col gap-3">
      <SectionHeader
        title="By block"
        trailing={<span className="text-xs text-muted-foreground max-sm:hidden">Click a block to show only its categories</span>}
      />
      <div className="grid gap-4 md:grid-cols-3">
        {blocks.map((t) => (
          <BlockCard key={t.block} totals={t} details={details[t.block]} href={toggle(t.block)} active={block === t.block} />
        ))}
      </div>
    </section>
  );
}

function CategorySection({ rows, month, year, walletId, block }: UrlProps & { rows: Row[] }) {
  return (
    <div id="category-breakdown" className="flex scroll-mt-4 flex-col gap-2">
      {block && <BlockFilterChip block={block} clearHref={buildAnalysisUrl(month, year, walletId)} />}
      <CategoryBreakdownTable
        categoryBreakdown={block ? rows.filter((r) => r.block === block) : rows}
        month={month}
        year={year}
        walletId={walletId}
        titleSuffix={block ? BLOCK_META[block].label : undefined}
      />
    </div>
  );
}

function CategoriesView({ data, bills, month, year, walletId, block, walletOptions }: UrlProps & Loaded & { walletOptions: WalletOption[] }) {
  const rows = data.categoryBreakdown;
  // Pay bills is for the running month only; a past month's unpaid bill is history.
  const unpaid = bills.open ? unpaidBills(bills.bills) : [];
  return (
    <>
      <SavingsHero
        savingsRate={data.savingsRate}
        realSavings={data.realSavings}
        totalIncome={data.totalIncome}
        totalExpenses={data.totalExpenses}
        totalBudget={data.totalBudget}
        pendingFixed={unpaid.reduce((s, b) => s + b.amount, 0)}
        {...periodDays(month, year)}
      />
      <AttentionCards insights={buildHomeInsights(rows, unpaid)} payBills={{ bills, walletOptions }} />
      <BlockCards data={data} bills={bills} month={month} year={year} walletId={walletId} block={block} />
      <CategorySection rows={rows} month={month} year={year} walletId={walletId} block={block} />
    </>
  );
}

function blockOver(rows: Row[], blocks: BlockTotals[], block: SpendingBlock) {
  return { names: overBudgetIn(rows, block).names, amount: blocks.find((b) => b.block === block)?.over ?? 0 };
}

/** From Categories' left in budget to Safe to spend (ADR-083). */
function checkAgainstPlan(data: Analysis, blocks: BlockTotals[], safe: SafeToSpendResult) {
  const flexible = blocks.find((b) => b.block === "FLEXIBLE");
  const rows = data.categoryBreakdown;
  return planCheck({
    left: data.totalBudget - data.totalExpenses,
    flexibleLeft: (flexible?.budget ?? 0) - (flexible?.spent ?? 0),
    essentialsOver: blockOver(rows, blocks, "ESSENTIAL"),
    fixedOver: blockOver(rows, blocks, "FIXED"),
    safe: safe.safe,
    groups: safe.groups,
    opening: safe.openingBase,
  });
}

/** What only the running period shows: Safe to spend and periodic purchases. */
async function runningPeriodData(open: boolean) {
  if (!open) return [null, null] as const;
  return Promise.all([getSafeToSpend(), getPeriodicPurchases()]);
}

// The plan by block (ADR-082): the period's plan, Safe to spend checked against
// it (running period only, ADR-083), Flexible's next period and Essentials
// against their recent average, and periodic purchases to set aside for
// (running period only, ADR-084).
async function BlocksView({ data, month, year, walletId }: UrlProps & { data: Analysis }) {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { daysElapsed, daysInPeriod } = periodDays(month, year);
  const open = daysElapsed !== null && daysInPeriod !== null;
  const [history, nextInputs, [safe, periodic]] = await Promise.all([
    getCategoryAverages(month, year, walletId),
    getFlexibleNextInputs(month, year),
    runningPeriodData(open),
  ]);
  const rows = data.categoryBreakdown;
  const { blocks, unassigned } = summarizeBlocks(rows);
  const plan = periodPlan({
    income: data.totalIncome,
    spent: data.totalExpenses,
    budget: data.totalBudget,
    blocks,
    outside: unassigned,
    open,
  });
  const next = shiftMonth(month, year, 1);
  const flexBudget = blocks.find((b) => b.block === "FLEXIBLE")?.budget ?? 0;
  return (
    <>
      <PlanHero plan={plan} daysLeft={open ? daysInPeriod - daysElapsed : null} safe={safe?.safe ?? null} />
      {safe && <PlanCheckCard data={safe} check={checkAgainstPlan(data, blocks, safe)} month={month} />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <FlexibleNextCard
          next={flexibleNext(nextInputs.slots, flexBudget)}
          month={next.month}
          endingBy={MONTH_NAMES[shiftMonth(next.month, next.year, ENDING_WINDOW - 1).month - 1]}
          cards={open ? cardLandings(nextInputs.cards, appToday(), startDay) : []}
        />
        <EssentialsTrend rows={essentialRows(rows, history.averages)} rangeLabel={periodRangeLabel(history.from, history.to)} />
      </div>
      {periodic && (
        <PeriodicPurchasesCard data={{ ...periodic, budgets: Object.fromEntries(periodic.budgets) }} plannedToSave={plan.planned} />
      )}
    </>
  );
}

export async function AnalysisDashboard({ month, year, walletId, view, block, walletOptions, currentParams }: Props) {
  const [data, bills] = await Promise.all([getMonthlyAnalysis(month, year, walletId), getBills(month, year)]);

  if (data.totalIncome === 0 && data.totalExpenses === 0) {
    return (
      <div className="rounded-2xl border border-dashed p-12 text-center text-sm text-muted-foreground">
        Nothing logged for this month yet. Add a transaction from the Ledger tab.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <AnalysisViewTabs view={view} currentParams={currentParams} />
      </div>

      {/* Legacy: only appears for historical MoneyLover rows whose category isn't mapped. */}
      {data.uncategorizedCount > 0 && (
        <div className="rounded-xl border border-warning/20 bg-warning/10 px-4 py-3 text-sm text-warning">
          {data.uncategorizedCount} imported transaction(s) have unmapped categories and are excluded.{" "}
          <Link href="/settings/mappings" className="underline underline-offset-2">
            Legacy mappings
          </Link>
        </div>
      )}

      {view === "blocks" ? (
        <BlocksView data={data} month={month} year={year} walletId={walletId} />
      ) : (
        <CategoriesView data={data} bills={bills} month={month} year={year} walletId={walletId} block={block} walletOptions={walletOptions} />
      )}

      <Link
        href={`/expenses?view=ledger&month=${month}&year=${year}`}
        className="flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground"
      >
        See every transaction in the Ledger <ArrowRightIcon className="size-3.5" aria-hidden />
      </Link>
    </div>
  );
}
