import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma";
import { currentFinancialMonth } from "@/lib/financial-period-utils";
import {
  envelopeTotals,
  readEnvelopes,
  splitDeposit,
  splitWithdrawal,
  vaultCoverage,
  type Period,
} from "@/lib/vault-allocation";

// Server side of the per-expense envelopes (ADR-072): loads a vault's
// expenses with their earmarks there, and works out the earmarks a new
// vault entry writes.

type Client = Prisma.TransactionClient | typeof db;

export function currentFinancialPeriod(): Period & { startDay: number } {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { month, year } = currentFinancialMonth(startDay);
  return { month, year, startDay };
}

/** Include for a vault's active expenses with every earmark they hold. */
export const EXPENSES_WITH_EARMARKS = {
  where: { active: true },
  include: { earmarks: { select: { amount: true, vaultEntry: { select: { vaultId: true, date: true } } } } },
} satisfies Prisma.Vault$recurringExpensesArgs;

type ExpenseWithEarmarks = {
  id: string;
  name: string;
  estimatedAmount: number;
  nextDueDate: Date;
  vaultPriority: number | null;
  startsOn: Date | null;
  inBudget: boolean;
  appCategoryId: string | null;
  earmarks: { amount: number; vaultEntry: { vaultId: string; date: Date } }[];
};

/** A vault's expenses as envelope items: only the earmarks held in that vault count. */
export function toEnvelopeItems(vaultId: string, expenses: ExpenseWithEarmarks[], period: Period) {
  return expenses.map((r) => {
    const here = r.earmarks.filter((e) => e.vaultEntry.vaultId === vaultId);
    return {
      id: r.id,
      name: r.name,
      estimatedAmount: r.estimatedAmount,
      nextDueDate: r.nextDueDate,
      vaultPriority: r.vaultPriority,
      startsOn: r.startsOn,
      byDate: !r.inBudget,
      appCategoryId: r.appCategoryId,
      ...envelopeTotals(
        here.map((e) => ({ amount: e.amount, date: e.vaultEntry.date })),
        period,
      ),
    };
  });
}

/** One vault's balance and per-expense coverage, read inside `client` (a transaction or db). */
export async function loadVaultEnvelopes(client: Client, vaultId: string, period: Period = currentFinancialPeriod()) {
  const vault = await client.vault.findUniqueOrThrow({
    where: { id: vaultId },
    select: {
      name: true,
      archivedAt: true,
      fundingCategoryId: true,
      entries: { select: { amount: true } },
      recurringExpenses: EXPENSES_WITH_EARMARKS,
    },
  });
  const balance = vault.entries.reduce((s, e) => s + e.amount, 0);
  const items = toEnvelopeItems(vaultId, vault.recurringExpenses, period);
  return { vault, balance, items, ...vaultCoverage(balance, items, period) };
}

export type EarmarkInput = { recurringExpenseId: string; amount: number };

function toInputs(byExpense: Map<string, number>, sign: 1 | -1): EarmarkInput[] {
  return [...byExpense].map(([recurringExpenseId, amount]) => ({ recurringExpenseId, amount: sign * amount }));
}

/**
 * The earmarks a new entry of `amount` writes in a vault: a deposit fills the
 * envelopes, a withdrawal empties them (the paid expense's first).
 */
export async function earmarksForEntry(
  client: Client,
  vaultId: string,
  amount: number,
  payingId: string | null = null,
): Promise<EarmarkInput[]> {
  const state = await loadVaultEnvelopes(client, vaultId);
  if (state.items.length === 0 || amount === 0) return [];
  if (amount > 0) return toInputs(splitDeposit(amount, state.lines).byExpense, 1);
  return toInputs(splitWithdrawal(-amount, readEnvelopes(state.balance, state.items), payingId), -1);
}
