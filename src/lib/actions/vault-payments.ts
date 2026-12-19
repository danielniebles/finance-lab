"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { TransactionSource, type Prisma } from "@/generated/prisma";
import { rollCycle } from "@/lib/recurring-utils";
import { planVaultPayment } from "@/lib/vault-allocation";
import { earmarksForEntry, loadVaultEnvelopes } from "@/lib/queries/vault-envelopes";

// Paying purchases out of a vault in one go (ADR-085): top up what the
// balance lacks, withdraw, and roll the paid expenses' cycles.

export type VaultPaymentInput = {
  /** Null: not one of the vault's recurring expenses, a plain withdrawal. */
  expenseId: string | null;
  label: string;
  amount: number;
  /** Category its part of the top-up is recorded under. */
  categoryId: string | null;
};

/** What a payment wrote, so it can be undone. */
export type VaultPaymentRecord = {
  entryIds: string[];
  transactionIds: string[];
  payments: { id: string; expenseId: string }[];
};

type Tx = Prisma.TransactionClient;

function revalidatePaths() {
  for (const path of ["/vaults", "/overview", "/loans", "/expenses", "/trends"]) revalidatePath(path);
}

type TopUpSource = { vaultId: string; vaultName: string; walletId: string; date: Date };

/** A payment's part of the top-up: a categorized expense linked to its vault entry (ADR-045). */
async function topUpFor(tx: Tx, source: TopUpSource, payment: VaultPaymentInput, amount: number) {
  if (!payment.categoryId) throw new Error(`No category to record the top-up for ${payment.label}.`);
  const wallet = await tx.wallet.findUniqueOrThrow({
    where: { id: source.walletId },
    select: { name: true, accountId: true },
  });
  const transaction = await tx.transaction.create({
    data: {
      amount: -amount,
      date: source.date,
      appCategoryId: payment.categoryId,
      wallet: wallet.name,
      walletId: source.walletId,
      note: `Moved to vault: ${source.vaultName} (${payment.label})`,
      source: TransactionSource.MANUAL,
    },
  });
  const earmarks = payment.expenseId ? [{ recurringExpenseId: payment.expenseId, amount }] : [];
  const entry = await tx.vaultEntry.create({
    data: {
      vaultId: source.vaultId,
      amount,
      date: source.date,
      notes: `Top-up for: ${payment.label}`,
      sourceAccountId: wallet.accountId,
      sourceWalletId: source.walletId,
      transactionId: transaction.id,
      earmarks: { create: earmarks },
    },
  });
  return { transactionId: transaction.id, entryId: entry.id };
}

async function withdrawFor(tx: Tx, vaultId: string, date: Date, payment: VaultPaymentInput): Promise<string> {
  const earmarks = await earmarksForEntry(tx, vaultId, -payment.amount, payment.expenseId);
  const entry = await tx.vaultEntry.create({
    data: {
      vaultId,
      amount: -payment.amount,
      date,
      notes: `Payment for: ${payment.label}`,
      earmarks: { create: earmarks },
    },
  });
  return entry.id;
}

/** Records the paid cycle. `paidAt` stays the moment of recording: Undo orders payments by it. */
async function recordCycle(tx: Tx, expenseId: string, amount: number, vaultEntryId: string): Promise<string> {
  const expense = await tx.recurringExpense.findUniqueOrThrow({ where: { id: expenseId } });
  const payment = await tx.recurringExpensePayment.create({
    data: { recurringExpenseId: expenseId, amount, dueDate: expense.nextDueDate, paidAt: new Date(), vaultEntryId },
  });
  await tx.recurringExpense.update({
    where: { id: expenseId },
    data: { nextDueDate: rollCycle(expense.nextDueDate, expense.cadenceMonths) },
  });
  return payment.id;
}

function validatePayments(payments: VaultPaymentInput[], knownIds: Set<string>) {
  if (payments.length === 0) throw new Error("Nothing to pay.");
  for (const p of payments) {
    if (!(p.amount > 0)) throw new Error(`The amount for ${p.label} must be greater than 0.`);
    if (p.expenseId && !knownIds.has(p.expenseId)) {
      throw new Error(`${p.label} is no longer funded by this vault. Draft the payment again.`);
    }
  }
}

/**
 * Pays every item out of the vault, all or nothing. `expectedTopUp` is what
 * the user approved: if the vault moved since and it no longer matches,
 * nothing is written.
 */
export async function payFromVault(data: {
  vaultId: string;
  payments: VaultPaymentInput[];
  date: Date;
  walletId: string | null;
  expectedTopUp: number;
}): Promise<VaultPaymentRecord> {
  const { vaultId, payments, date, walletId, expectedTopUp } = data;

  const record = await db.$transaction(async (tx) => {
    const { vault, balance, items } = await loadVaultEnvelopes(tx, vaultId);
    validatePayments(payments, new Set(items.map((i) => i.id)));
    const plan = planVaultPayment(balance, items, payments);
    if (Math.abs(plan.topUp - expectedTopUp) > 0.5) {
      throw new Error(`${vault.name}'s balance changed since this was drafted. Ask for the payment again.`);
    }

    const out: VaultPaymentRecord = { entryIds: [], transactionIds: [], payments: [] };
    for (const [k, payment] of payments.entries()) {
      if (plan.topUpShares[k] <= 0) continue;
      if (!walletId) throw new Error("A wallet is needed for the top-up.");
      const source = { vaultId, vaultName: vault.name, walletId, date };
      const made = await topUpFor(tx, source, payment, plan.topUpShares[k]);
      out.transactionIds.push(made.transactionId);
      out.entryIds.push(made.entryId);
    }

    // Every withdrawal before any cycle rolls: a new due date would change
    // the coverage order the plan was worked out with.
    const withdrawals: string[] = [];
    for (const payment of payments) withdrawals.push(await withdrawFor(tx, vaultId, date, payment));
    out.entryIds.push(...withdrawals);
    for (const [k, { expenseId, amount }] of payments.entries()) {
      if (expenseId) out.payments.push({ id: await recordCycle(tx, expenseId, amount, withdrawals[k]), expenseId });
    }
    return out;
  });

  revalidatePaths();
  return record;
}

/** Takes a `payFromVault` back whole, while each payment is still its expense's latest. */
export async function undoVaultPayment(record: VaultPaymentRecord) {
  await db.$transaction(async (tx) => {
    for (const { id, expenseId } of record.payments) {
      const last = await tx.recurringExpensePayment.findFirst({
        where: { recurringExpenseId: expenseId },
        orderBy: { paidAt: "desc" },
      });
      if (!last || last.id !== id) {
        throw new Error("Can't undo: one of these expenses was paid, skipped or undone since.");
      }
      await tx.recurringExpensePayment.delete({ where: { id } });
      await tx.recurringExpense.update({ where: { id: expenseId }, data: { nextDueDate: last.dueDate } });
    }
    // deleteMany: any of these may already be gone from its ledger.
    await tx.vaultEntry.deleteMany({ where: { id: { in: record.entryIds } } });
    await tx.transaction.deleteMany({ where: { id: { in: record.transactionIds } } });
  });

  revalidatePaths();
}
