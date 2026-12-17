import { db } from "@/lib/db";
import {
  appToday,
  currentFinancialMonth,
  getFinancialPeriodBounds,
  utcDayNumber,
} from "@/lib/financial-period-utils";
import { getBills } from "@/lib/queries/bills";
import { getDeclaredIncome } from "@/lib/queries/income";
import { getMonthSummary } from "@/lib/queries/installments";
import { isForDebtor } from "@/lib/installment-display";
import { slotInterest } from "@/lib/installment-utils";
import { getVaultObligations } from "@/lib/queries/vaults";
import { getWalletBalances } from "@/lib/queries/wallets";
import { shiftMonth } from "@/lib/trend-utils";
import {
  averagePerDay,
  computeSafeToSpend,
  fixedStillToSpend,
  type Commitment,
  type OptionalSetAside,
  type SafeToSpend,
} from "@/lib/safe-to-spend-display";
import {
  flowKey,
  inferCardPayments,
  inferExpectedIncome,
  suggestInstallments,
  type FlowOccurrence,
  type InstallmentSuggestion,
} from "@/lib/safe-to-spend-flows";

// Safe to spend until payday (ADR-067, ADR-068): loads balances, this
// period's commitments, their payment history and the flows inferred from
// past periods; the rules live in lib/safe-to-spend-display.ts and
// lib/safe-to-spend-flows.ts.

const DAY_MS = 86_400_000;
const HISTORY_TAKE = 3;
const USUAL_PERIODS = 3;
/** Category that card bills are paid under (ADR-068). */
export const CARD_PAYMENT_CATEGORY = "Credit Cards";

type Period = { start: Date; end: Date };

function startDayFromEnv(): number {
  return parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
}

/** This period first, then the USUAL_PERIODS before it. */
function recentPeriods(month: number, year: number, startDay: number): Period[] {
  return Array.from({ length: USUAL_PERIODS + 1 }, (_, i) => {
    const p = shiftMonth({ month, year }, -i);
    return getFinancialPeriodBounds(p.month, p.year, startDay);
  });
}

/** Calendar days from the period start to the date's UTC day (ADR-081). */
function dayIndex(date: Date, start: Date): number {
  return utcDayNumber(date) - utcDayNumber(start);
}

function toOccurrence(t: { id: string; date: Date; amount: number; note: string | null }, periods: Period[]): FlowOccurrence | null {
  const periodsAgo = periods.findIndex((p) => t.date >= p.start && t.date < p.end);
  if (periodsAgo < 0) return null;
  const name = (t.note ?? "").trim();
  return {
    id: t.id,
    key: flowKey(name),
    name,
    periodsAgo,
    dayInPeriod: dayIndex(t.date, periods[periodsAgo].start),
    date: t.date,
    amount: Math.abs(t.amount),
  };
}

/** Groups (key, walletId) rows, keeping at most HISTORY_TAKE per key in the given order. */
function historyByKey(rows: { key: string; walletId: string | null }[]): Map<string, (string | null)[]> {
  const map = new Map<string, (string | null)[]>();
  for (const r of rows) {
    const list = map.get(r.key) ?? [];
    if (list.length < HISTORY_TAKE) list.push(r.walletId);
    map.set(r.key, list);
  }
  return map;
}

async function billCommitments(month: number, year: number): Promise<Commitment[]> {
  const { bills } = await getBills(month, year);
  const unpaid = bills.filter((b) => !b.paid && b.budget > 0);
  if (unpaid.length === 0) return [];
  const payments = await db.transaction.findMany({
    where: { budgetItemId: { in: unpaid.map((b) => b.id) }, amount: { lt: 0 } },
    orderBy: { date: "desc" },
    select: { budgetItemId: true, walletId: true },
  });
  const history = historyByKey(payments.map((p) => ({ key: p.budgetItemId as string, walletId: p.walletId })));
  return unpaid.map((b) => ({ kind: "bill", name: b.name, amount: b.budget, paymentWallets: history.get(b.id) ?? [] }));
}

/** Unpaid slots this period, plus the interest in your own ones (ADR-075). */
async function installmentCommitments(month: number, year: number): Promise<{ commitments: Commitment[]; interest: number }> {
  const { dueThisMonth } = await getMonthSummary(month, year);
  const unpaid = dueThisMonth.filter((d) => d.payment === null);
  if (unpaid.length === 0) return { commitments: [], interest: 0 };
  const interest = unpaid
    .filter((d) => !isForDebtor(d.installment))
    .reduce((s, d) => s + slotInterest(d.installment, d.installmentNum), 0);
  const payments = await db.installmentPayment.findMany({
    where: { installmentId: { in: [...new Set(unpaid.map((d) => d.installment.id))] } },
    orderBy: { paidAt: "desc" },
    select: { installmentId: true, transaction: { select: { walletId: true } }, loan: { select: { walletId: true } } },
  });
  const history = historyByKey(
    payments.map((p) => ({ key: p.installmentId, walletId: p.transaction?.walletId ?? p.loan?.walletId ?? null })),
  );
  const commitments: Commitment[] = unpaid.map((d) => ({
    kind: "installment",
    name: d.installment.description,
    amount: d.amount,
    paymentWallets: history.get(d.installment.id) ?? [],
    forDebtor: isForDebtor(d.installment),
  }));
  return { commitments, interest };
}

/** Mandatory vaults are committed; leisure ones are optional (ADR-068). */
async function vaultCommitments(
  month: number,
  year: number,
): Promise<{ committed: Commitment[]; optional: OptionalSetAside[] }> {
  const { vaults } = await getVaultObligations(month, year);
  const pending = vaults.filter((v) => v.stillNeeded > 0);
  const mandatory = pending.filter((v) => v.kind === "MANDATORY");
  const optional = pending.filter((v) => v.kind !== "MANDATORY").map((v) => ({ name: v.name, amount: v.stillNeeded }));
  if (mandatory.length === 0) return { committed: [], optional };
  const entries = await db.vaultEntry.findMany({
    where: { vaultId: { in: mandatory.map((v) => v.id) }, amount: { gt: 0 } },
    orderBy: { date: "desc" },
    select: { vaultId: true, sourceWalletId: true, transaction: { select: { walletId: true } } },
  });
  const history = historyByKey(
    entries.map((e) => ({ key: e.vaultId, walletId: e.transaction?.walletId ?? e.sourceWalletId })),
  );
  const committed: Commitment[] = mandatory.map((v) => ({
    kind: "vault",
    name: v.name,
    amount: v.stillNeeded,
    paymentWallets: history.get(v.id) ?? [],
  }));
  return { committed, optional };
}

/** Active recurring expenses with no funding vault, due before payday (overdue included). */
async function recurringCommitments(periodEnd: Date): Promise<Commitment[]> {
  const rows = await db.recurringExpense.findMany({
    where: { active: true, fundingVaultId: null, nextDueDate: { lt: periodEnd } },
    select: { name: true, estimatedAmount: true },
  });
  return rows.map((r) => ({ kind: "recurring", name: r.name, amount: r.estimatedAmount, paymentWallets: [] }));
}

/**
 * Fixed, non-bill budgets per category against what was spent in it this
 * period. `categoryIds` are every fixed or bill category: their spending is
 * committed separately, so the usual pace leaves them out (only variable
 * spending is "usual").
 */
async function fixedBudgets(period: Period): Promise<{ commitments: Commitment[]; categoryIds: string[] }> {
  const all = await db.budgetItem.findMany({
    where: { OR: [{ budgetType: "FIXED" }, { isBill: true }] },
    select: { amount: true, isBill: true, appCategoryId: true, appCategory: { select: { name: true } } },
  });
  const items = all.filter((i) => !i.isBill);
  const committedCategoryIds = [...new Set(all.map((i) => i.appCategoryId))];
  const budgets = new Map<string, { category: string; budget: number }>();
  for (const i of items) {
    const entry = budgets.get(i.appCategoryId) ?? { category: i.appCategory.name, budget: 0 };
    entry.budget += i.amount;
    budgets.set(i.appCategoryId, entry);
  }
  const categoryIds = [...budgets.keys()];
  if (categoryIds.length === 0) return { commitments: [], categoryIds: committedCategoryIds };
  const spent = await db.transaction.groupBy({
    by: ["appCategoryId"],
    _sum: { amount: true },
    where: { appCategoryId: { in: categoryIds }, date: { gte: period.start, lt: period.end }, amount: { lt: 0 }, isTransfer: false },
  });
  const spentBy = new Map(spent.map((s) => [s.appCategoryId, Math.abs(s._sum.amount ?? 0)]));
  const rows = [...budgets].map(([id, b]) => ({ ...b, spent: spentBy.get(id) ?? 0 }));
  return { commitments: fixedStillToSpend(rows), categoryIds: committedCategoryIds };
}

const flowSelect = { id: true, date: true, amount: true, note: true } as const;

/** Income into spending wallets over this and the previous periods; no transfers or loan repayments. */
async function incomeOccurrences(walletIds: string[], periods: Period[]): Promise<FlowOccurrence[]> {
  const rows = await db.transaction.findMany({
    where: {
      walletId: { in: walletIds },
      date: { gte: periods[periods.length - 1].start, lt: periods[0].end },
      amount: { gt: 0 },
      isTransfer: false,
      loanPayments: { none: {} },
      loan: { is: null },
    },
    select: flowSelect,
  });
  return rows.flatMap((t) => toOccurrence(t, periods) ?? []);
}

/** Card bills paid from spending wallets that no installment slot accounts for. */
async function cardOccurrences(walletIds: string[], periods: Period[], cardCategoryId: string | null) {
  if (!cardCategoryId) return [];
  const rows = await db.transaction.findMany({
    where: {
      walletId: { in: walletIds },
      appCategoryId: cardCategoryId,
      date: { gte: periods[periods.length - 1].start, lt: periods[0].end },
      amount: { lt: 0 },
      installmentPayments: { none: {} },
    },
    select: flowSelect,
  });
  return rows.flatMap((t) => toOccurrence(t, periods) ?? []);
}

/** Everyday spend per day from the spending wallets over the previous periods. */
async function usualDailySpend(walletIds: string[], periods: Period[], excludedCategoryIds: string[]) {
  if (walletIds.length === 0) return null;
  const from = periods[periods.length - 1].start;
  const start = periods[0].start;
  const agg = await db.transaction.aggregate({
    _sum: { amount: true },
    where: {
      walletId: { in: walletIds },
      date: { gte: from, lt: start },
      amount: { lt: 0 },
      isTransfer: false,
      budgetItemId: null,
      vaultEntry: { is: null },
      loan: { is: null },
      loanPayments: { none: {} },
      installmentPayments: { none: {} },
      OR: [{ appCategoryId: null }, { appCategoryId: { notIn: excludedCategoryIds } }],
    },
  });
  const days = Math.round((start.getTime() - from.getTime()) / DAY_MS);
  return averagePerDay(Math.abs(agg._sum.amount ?? 0), days);
}

export type SuggestionCard = { id: string; name: string; color: string | null };
export type SuggestionDebtor = { id: string; name: string };
export type InstallmentSuggestionWithCard = InstallmentSuggestion & { cardId: string | null };

export type InstallmentSuggestions = {
  items: InstallmentSuggestionWithCard[];
  cards: SuggestionCard[];
  debtors: SuggestionDebtor[];
  /** Σ monthly amount of active installments that aren't for a debtor. */
  installmentsPerMonth: number;
};

async function installmentSuggestions(occurrences: FlowOccurrence[]): Promise<InstallmentSuggestions> {
  const [dismissed, cards, debtors, active] = await Promise.all([
    db.installmentSuggestionDismissal.findMany({ select: { key: true } }),
    db.creditCard.findMany({ select: { id: true, name: true, color: true }, orderBy: { name: "asc" } }),
    db.debtor.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.installment.findMany({
      where: { debtorId: null, fundingAccountId: null },
      select: { monthlyAmount: true, numInstallments: true, _count: { select: { payments: true } } },
    }),
  ]);
  const items = suggestInstallments(occurrences, new Set(dismissed.map((d) => d.key))).map((s) => ({
    ...s,
    cardId: cards.find((c) => s.key.includes(c.name.toLowerCase()))?.id ?? null,
  }));
  const installmentsPerMonth = active
    .filter((i) => i._count.payments < i.numInstallments)
    .reduce((sum, i) => sum + i.monthlyAmount, 0);
  return { items, cards, debtors, installmentsPerMonth };
}

export type SafeToSpendResult = SafeToSpend & {
  periodEnd: Date;
  spendingWalletNames: string[];
  suggestions: InstallmentSuggestions;
  /** Interest in your own installment slots still due this period (ADR-075). */
  installmentInterest: number;
};

async function spendingWalletsNow() {
  const { accounts } = await getWalletBalances();
  const allWallets = accounts.flatMap((a) =>
    a.wallets.map((w) => ({ ...w, label: a.wallets.length > 1 ? w.name : a.name })),
  );
  const spendingWallets = allWallets
    .filter((w) => w.isSpending)
    .map((w) => ({ id: w.id, name: w.label, balance: w.balance }));
  return { allWallets, spendingWallets };
}

export async function getSafeToSpend(now: Date = new Date()): Promise<SafeToSpendResult> {
  const startDay = startDayFromEnv();
  const { month, year } = currentFinancialMonth(startDay, now);
  const today = appToday(now);
  const periods = recentPeriods(month, year, startDay);
  const current = periods[0];

  const [{ allWallets, spendingWallets }, cardCategory] = await Promise.all([
    spendingWalletsNow(),
    db.appCategory.findUnique({ where: { name: CARD_PAYMENT_CATEGORY }, select: { id: true } }),
  ]);
  const walletIds = spendingWallets.map((w) => w.id);

  const [bills, installments, vaults, recurring, fixed, income, cards, declared] = await Promise.all([
    billCommitments(month, year),
    installmentCommitments(month, year),
    vaultCommitments(month, year),
    recurringCommitments(current.end),
    fixedBudgets(current),
    incomeOccurrences(walletIds, periods),
    cardOccurrences(walletIds, periods, cardCategory?.id ?? null),
    getDeclaredIncome(walletIds, current, now),
  ]);
  const excluded = [...fixed.categoryIds, ...(cardCategory ? [cardCategory.id] : [])];
  const [usual, suggestions] = await Promise.all([
    usualDailySpend(walletIds, periods, excluded),
    installmentSuggestions(cards),
  ]);

  const cardCommitments: Commitment[] = inferCardPayments(cards, current.start).map((f) => ({
    kind: "card",
    name: f.name,
    amount: f.amount,
    paymentWallets: [],
  }));

  const result = computeSafeToSpend({
    spendingWallets,
    commitments: [...bills, ...installments.commitments, ...vaults.committed, ...fixed.commitments, ...cardCommitments, ...recurring],
    walletNames: new Map(allWallets.map((w) => [w.id, w.label])),
    today,
    periodEnd: current.end,
    usualDailySpend: usual,
    // Declared schedules win; inference is the fallback (ADR-069).
    expectedIncome: declared ?? inferExpectedIncome(income, dayIndex(today, current.start), current.start),
    optional: vaults.optional,
  });
  return { ...result, periodEnd: current.end, spendingWalletNames: spendingWallets.map((w) => w.name),
    suggestions,
    installmentInterest: installments.interest,
  };
}
