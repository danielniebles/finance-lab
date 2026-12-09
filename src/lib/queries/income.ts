import { db } from "@/lib/db";
import {
  buildOccurrences,
  declaredExpectedIncome,
  todayValue,
  type IncomeOccurrence,
  type IncomeSignal,
  type ScheduleLike,
  type VaultNeedLike,
  dayValue,
} from "@/lib/income-display";
import { getVaults } from "@/lib/queries/vaults";
import type { ExpectedFlow } from "@/lib/safe-to-spend-flows";

// Declared income (ADR-069): schedules, their split rules, and the signals
// (income transactions, account entries) that may be an occurrence landing.
// The rules live in lib/income-display.ts.

const DAY_MS = 86_400_000;
const LOOKBACK_DAYS = 45;
const HORIZON_MONTHS = 7;
/** Signals are read a little wider than the occurrences they could match. */
const SIGNAL_MARGIN_DAYS = 10;

export type IncomeRuleRow = {
  id: string;
  percent: number;
  vaultId: string | null;
  walletId: string | null;
  targetName: string;
  color: string | null;
  kind: "vault" | "wallet";
};

export type IncomeScheduleRow = ScheduleLike & {
  walletName: string;
  walletColor: string | null;
  walletIsSpending: boolean;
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

export type IncomePlan = {
  schedules: IncomeScheduleRow[];
  /** From LOOKBACK_DAYS ago to HORIZON_MONTHS ahead, by date. */
  occurrences: IncomeOccurrence[];
  wallets: { id: string; label: string; color: string | null }[];
  targets: IncomeTargetOption[];
};

type WalletWithAccount = { id: string; name: string; color: string | null; isSpending: boolean; accountId: string; account: { name: string; color: string | null; _count: { wallets: number } } };

function walletLabel(w: WalletWithAccount): string {
  return w.account._count.wallets > 1 ? `${w.account.name} › ${w.name}` : w.account.name;
}

const walletSelect = {
  id: true,
  name: true,
  color: true,
  isSpending: true,
  accountId: true,
  account: { select: { name: true, color: true, _count: { select: { wallets: true } } } },
} as const;

async function loadSchedules(): Promise<IncomeScheduleRow[]> {
  const rows = await db.incomeSchedule.findMany({
    orderBy: { firstDate: "asc" },
    include: {
      wallet: { select: walletSelect },
      rules: {
        orderBy: { sortOrder: "asc" },
        include: { vault: { select: { name: true, color: true } }, wallet: { select: walletSelect } },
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
    rules: s.rules.map((r) => ({
      id: r.id,
      percent: r.percent,
      vaultId: r.vaultId,
      walletId: r.walletId,
      targetName: r.vault?.name ?? (r.wallet ? walletLabel(r.wallet) : "—"),
      color: r.vault?.color ?? r.wallet?.color ?? r.wallet?.account.color ?? null,
      kind: r.vaultId ? "vault" : "wallet",
    })),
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
        ...[...vaults]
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

export async function getIncomePlan(now: Date = new Date()): Promise<IncomePlan> {
  const today = todayValue(now);
  const from = today - LOOKBACK_DAYS * DAY_MS;
  const to = Date.UTC(now.getFullYear(), now.getMonth() + HORIZON_MONTHS, now.getDate());
  const [schedules, options] = await Promise.all([loadSchedules(), targetOptions()]);
  const occurrences = await occurrencesFor(schedules, from, to, now);
  return { schedules, occurrences, ...options };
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
  const start = Date.UTC(period.start.getFullYear(), period.start.getMonth(), period.start.getDate());
  const end = Date.UTC(period.end.getFullYear(), period.end.getMonth(), period.end.getDate());
  const rows = await db.incomeSchedule.findMany({
    where: { walletId: { in: spendingWalletIds }, OR: [{ endedOn: null }, { endedOn: { gt: period.start } }] },
    select: { id: true, name: true, kind: true, amount: true, firstDate: true, cadenceMonths: true, endedOn: true, walletId: true, wallet: { select: { accountId: true } } },
  });
  if (rows.length === 0) return null;
  const schedules: ScheduleLike[] = rows.map(({ wallet, ...s }) => ({ ...s, accountId: wallet.accountId }));
  const occurrences = await occurrencesFor(schedules, start, end, now);
  return declaredExpectedIncome(occurrences, new Set(spendingWalletIds), period.start);
}
