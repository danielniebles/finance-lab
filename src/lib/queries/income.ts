import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma";
import {
  buildOccurrences,
  declaredExpectedIncome,
  todayValue,
  type IncomeOccurrence,
  type IncomeSignal,
  type ScheduleLike,
  type VaultNeedLike,
  dayValue,
  groupMoves,
  type SplitKind,
  type IncomeMove,
  type MoveLike,
} from "@/lib/income-display";
import { getCostPlan, type LoadedCostPlan } from "@/lib/queries/cost-plan";
import { getVaults } from "@/lib/queries/vaults";
import type { ExpectedFlow } from "@/lib/safe-to-spend-flows";

// Declared income (ADR-069): schedules, their split rules, and the signals
// (income transactions, account entries) that may be an occurrence landing.
// The rules live in lib/income-display.ts.

const DAY_MS = 86_400_000;
const LOOKBACK_DAYS = 45;
const HORIZON_MONTHS = 7;
const HISTORY_MONTHS = 6;
/** Signals are read a little wider than the occurrences they could match. */
const SIGNAL_MARGIN_DAYS = 10;

export type IncomeRuleRow = {
  id: string;
  percent: number;
  vaultId: string | null;
  walletId: string | null;
  targetName: string;
  color: string | null;
  kind: SplitKind;
  /** Payment lines (ADR-092): the fixed amount and the category it's recorded in. */
  amount: number | null;
  /** What its vault's goal still lacks; null without a goal. */
  cap: number | null;
  categoryId: string | null;
  categoryName: string | null;
};

export type IncomeScheduleRow = ScheduleLike & {
  walletName: string;
  walletColor: string | null;
  walletIsSpending: boolean;
  walletIsSavings: boolean;
  rules: IncomeRuleRow[];
};

export type IncomeTargetOption = {
  value: string;
  label: string;
  color: string | null;
  kind: "vault" | "wallet";
  /** Vaults only: what `vaultNeed` measures; the dialog sizes it to the income's dates. */
  vault?: VaultNeedLike;
};

/** A received or skipped occurrence and what its split moved (ADR-074). */
export type IncomeHistoryRow = {
  receiptId: string;
  scheduleId: string;
  dueOn: Date;
  status: "received" | "skipped";
  amount: number | null;
  receivedOn: Date | null;
  moves: IncomeMove[];
};

export type IncomePlan = {
  schedules: IncomeScheduleRow[];
  /** From LOOKBACK_DAYS ago to HORIZON_MONTHS ahead, by date. */
  occurrences: IncomeOccurrence[];
  /** Receipts due in the last HISTORY_MONTHS (or later), newest first. */
  history: IncomeHistoryRow[];
  wallets: { id: string; label: string; color: string | null }[];
  targets: IncomeTargetOption[];
  /** Categories a payment line can be recorded in. */
  categories: { id: string; name: string }[];
  /** Costs that come back: what a prima or any extra covers when it lands (ADR-093). */
  costPlan: LoadedCostPlan;
};

type WalletWithAccount = { id: string; name: string; color: string | null; isSpending: boolean; isSavings: boolean; accountId: string; account: { name: string; color: string | null; _count: { wallets: number } } };

function walletLabel(w: WalletWithAccount): string {
  return w.account._count.wallets > 1 ? `${w.account.name} › ${w.name}` : w.account.name;
}

const walletSelect = {
  id: true,
  name: true,
  color: true,
  isSpending: true,
  isSavings: true,
  accountId: true,
  account: { select: { name: true, color: true, _count: { select: { wallets: true } } } },
} as const;

function ruleKind(r: { vaultId: string | null; walletId: string | null }): SplitKind {
  if (r.vaultId) return "vault";
  return r.walletId ? "wallet" : "payment";
}

const ruleInclude = {
  vault: { select: { name: true, color: true, goalType: true, archivedAt: true, targetAmount: true, entries: { select: { amount: true } } } },
  wallet: { select: walletSelect },
  appCategory: { select: { name: true } },
} as const;

type RuleWithTarget = Prisma.IncomeAllocationRuleGetPayload<{ include: typeof ruleInclude }>;

function ruleTarget(r: RuleWithTarget): { targetName: string; color: string | null } {
  if (r.vault) return { targetName: r.vault.name, color: r.vault.color };
  if (r.wallet) return { targetName: walletLabel(r.wallet), color: r.wallet.color ?? r.wallet.account.color };
  return { targetName: r.name ?? "—", color: null };
}

/** What a deadline goal still lacks. */
function goalGap(vault: RuleWithTarget["vault"]): number | null {
  if (vault?.goalType !== "FIXED_DEADLINE" || !vault.targetAmount) return null;
  return Math.max(0, vault.targetAmount - vault.entries.reduce((s, e) => s + e.amount, 0));
}

function toRuleRow(r: RuleWithTarget): IncomeRuleRow {
  return {
    id: r.id,
    percent: r.percent,
    vaultId: r.vaultId,
    walletId: r.walletId,
    ...ruleTarget(r),
    kind: ruleKind(r),
    amount: r.amount,
    cap: goalGap(r.vault),
    categoryId: r.appCategoryId,
    categoryName: r.appCategory?.name ?? null,
  };
}

async function loadSchedules(): Promise<IncomeScheduleRow[]> {
  const rows = await db.incomeSchedule.findMany({
    orderBy: { firstDate: "asc" },
    include: {
      wallet: { select: walletSelect },
      rules: {
        orderBy: { sortOrder: "asc" },
        include: ruleInclude,
      },
    },
  });
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    amount: s.amount,
    firstDate: s.firstDate,
    cadenceMonths: s.cadenceMonths,
    endedOn: s.endedOn,
    walletId: s.walletId,
    accountId: s.wallet.accountId,
    walletName: walletLabel(s.wallet),
    walletColor: s.wallet.color ?? s.wallet.account.color,
    walletIsSpending: s.wallet.isSpending,
    walletIsSavings: s.wallet.isSavings,
    // Vaults of costs that come back are covered by date, not by percentage (ADR-093); an archived one gets nothing (ADR-094).
    rules: s.rules.filter((r) => r.vault?.goalType !== "RECURRING" && !r.vault?.archivedAt).map(toRuleRow),
  }));
}

/** Positive, non-transfer, non-loan income into the schedules' wallets, and positive entries on their accounts. */
async function loadSignals(schedules: ScheduleLike[], from: number, to: number): Promise<IncomeSignal[]> {
  if (schedules.length === 0) return [];
  const range = { gte: new Date(from - SIGNAL_MARGIN_DAYS * DAY_MS), lt: new Date(to + SIGNAL_MARGIN_DAYS * DAY_MS) };
  const [txs, entries, claimed] = await Promise.all([
    db.transaction.findMany({
      where: {
        walletId: { in: [...new Set(schedules.map((s) => s.walletId))] },
        date: range,
        amount: { gt: 0 },
        isTransfer: false,
        vaultEntry: { is: null },
        loan: { is: null },
        loanPayments: { none: {} },
      },
      select: { id: true, date: true, amount: true, walletId: true },
    }),
    db.accountEntry.findMany({
      where: { accountId: { in: [...new Set(schedules.map((s) => s.accountId))] }, date: range, amount: { gt: 0 } },
      select: { id: true, date: true, amount: true, accountId: true },
    }),
    db.incomeReceipt.findMany({ select: { transactionId: true, accountEntryId: true } }),
  ]);
  const taken = new Set(claimed.flatMap((c) => [c.transactionId, c.accountEntryId]).filter(Boolean));
  return [
    ...txs.map((t) => ({ id: t.id, source: "transaction" as const, date: t.date, amount: t.amount, walletId: t.walletId, accountId: null })),
    ...entries.map((e) => ({ id: e.id, source: "entry" as const, date: e.date, amount: e.amount, walletId: null, accountId: e.accountId })),
  ].filter((s) => !taken.has(s.id));
}

async function occurrencesFor(schedules: ScheduleLike[], from: number, to: number, now: Date): Promise<IncomeOccurrence[]> {
  if (schedules.length === 0) return [];
  const [receipts, signals] = await Promise.all([
    db.incomeReceipt.findMany({
      where: { scheduleId: { in: schedules.map((s) => s.id) } },
      select: { scheduleId: true, dueOn: true, status: true, amount: true },
    }),
    loadSignals(schedules, from, to),
  ]);
  return buildOccurrences({ schedules, receipts, signals, from, to, today: todayValue(now) });
}

async function targetOptions(): Promise<{ wallets: IncomePlan["wallets"]; targets: IncomeTargetOption[] }> {
  const [vaults, dues, wallets] = await Promise.all([
    getVaults(),
    db.recurringExpense.findMany({
      where: { active: true, fundingVaultId: { not: null } },
      select: { fundingVaultId: true, estimatedAmount: true, cadenceMonths: true, nextDueDate: true },
    }),
    db.wallet.findMany({ orderBy: [{ account: { name: "asc" } }, { sortOrder: "asc" }], select: walletSelect }),
  ]);
  const walletRows = wallets.map((w) => ({ id: w.id, label: walletLabel(w), color: w.color ?? w.account.color }));
  return {
    wallets: walletRows,
    targets: [
      ...vaults
        // Costs that come back are covered by date: no percentage to give them.
        .filter((v) => v.goalType !== "RECURRING")
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((v) => ({
          value: `vault:${v.id}`,
          label: v.name,
          color: v.color,
          kind: "vault" as const,
          vault: {
            goalType: v.goalType,
            targetAmount: v.targetAmount,
            balance: v.balance,
            remaining: v.remaining,
            dues: dues
              .filter((d) => d.fundingVaultId === v.id)
              .map((d) => ({ dueOn: dayValue(d.nextDueDate), amount: d.estimatedAmount, cadenceMonths: d.cadenceMonths })),
          },
        })),
      ...walletRows.map((w) => ({ value: `wallet:${w.id}`, label: w.label, color: w.color, kind: "wallet" as const })),
    ],
  };
}

/** Where each transfer pair's incoming leg landed: the split's wallet moves. */
async function transferTargets(pairIds: string[]): Promise<Map<string, { id: string; name: string; color: string | null }>> {
  if (pairIds.length === 0) return new Map();
  const legs = await db.transaction.findMany({
    where: { transferPairId: { in: pairIds }, amount: { gt: 0 } },
    select: { transferPairId: true, walletRef: { select: walletSelect } },
  });
  return new Map(
    legs.flatMap((l) =>
      l.transferPairId && l.walletRef ? [[l.transferPairId, { id: l.walletRef.id, name: walletLabel(l.walletRef), color: l.walletRef.color ?? l.walletRef.account.color }]] : [],
    ),
  );
}

/** Today in APP_TIME_ZONE, HISTORY_MONTHS back, as UTC midnight. */
function historyFrom(now: Date): Date {
  const t = new Date(todayValue(now));
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - HISTORY_MONTHS, t.getUTCDate()));
}

async function loadHistory(now: Date): Promise<IncomeHistoryRow[]> {
  const receipts = await db.incomeReceipt.findMany({
    where: { dueOn: { gte: historyFrom(now) } },
    orderBy: [{ dueOn: "desc" }],
    include: {
      allocations: {
        include: {
          vaultEntry: { select: { vault: { select: { id: true, name: true, color: true } } } },
          transaction: { select: { id: true, note: true } },
        },
      },
    },
  });
  const wallets = await transferTargets(receipts.flatMap((r) => r.allocations.flatMap((a) => (a.transferPairId ? [a.transferPairId] : []))));
  return receipts.map((r) => {
    const moves: MoveLike[] = r.allocations.flatMap((a): MoveLike[] => {
      const vault = a.vaultEntry?.vault;
      if (vault) return [{ kind: "vault", targetId: vault.id, name: vault.name, color: vault.color, amount: a.amount }];
      if (a.transaction) return [{ kind: "payment", targetId: a.transaction.id, name: a.transaction.note ?? "Payment", color: null, amount: a.amount }];
      const wallet = a.transferPairId ? wallets.get(a.transferPairId) : undefined;
      return wallet ? [{ kind: "wallet", targetId: wallet.id, name: wallet.name, color: wallet.color, amount: a.amount }] : [];
    });
    return {
      receiptId: r.id,
      scheduleId: r.scheduleId,
      dueOn: r.dueOn,
      status: r.status === "RECEIVED" ? "received" : "skipped",
      amount: r.amount,
      receivedOn: r.receivedOn,
      moves: groupMoves(moves),
    };
  });
}

export async function getIncomePlan(now: Date = new Date()): Promise<IncomePlan> {
  const today = todayValue(now);
  const from = today - LOOKBACK_DAYS * DAY_MS;
  const t = new Date(today);
  const to = Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + HORIZON_MONTHS, t.getUTCDate());
  const [schedules, options, history, categories, costPlan] = await Promise.all([
    loadSchedules(),
    targetOptions(),
    loadHistory(now),
    db.appCategory.findMany({ where: { isTransfer: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getCostPlan(now),
  ]);
  const occurrences = await occurrencesFor(schedules, from, to, now);
  return { schedules, occurrences, history, categories, costPlan, ...options };
}

/**
 * Safe to spend's declared income (ADR-069): null when no live schedule lands
 * in a spending wallet, so the caller falls back to inference.
 */
export async function getDeclaredIncome(
  spendingWalletIds: string[],
  period: { start: Date; end: Date },
  now: Date = new Date(),
): Promise<ExpectedFlow[] | null> {
  // Period bounds are UTC midnights already (ADR-081).
  const start = period.start.getTime();
  const end = period.end.getTime();
  const rows = await db.incomeSchedule.findMany({
    where: { walletId: { in: spendingWalletIds }, OR: [{ endedOn: null }, { endedOn: { gt: period.start } }] },
    select: { id: true, name: true, kind: true, amount: true, firstDate: true, cadenceMonths: true, endedOn: true, walletId: true, wallet: { select: { accountId: true } } },
  });
  if (rows.length === 0) return null;
  const schedules: ScheduleLike[] = rows.map(({ wallet, ...s }) => ({ ...s, accountId: wallet.accountId }));
  const occurrences = await occurrencesFor(schedules, start, end, now);
  return declaredExpectedIncome(occurrences, new Set(spendingWalletIds), period.start);
}
