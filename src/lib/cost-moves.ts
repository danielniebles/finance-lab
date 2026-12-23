// Money moves shared by the leftover and an income landing (ADR-093). Server
// only: each runs inside the caller's transaction.

import { TransactionSource, type Prisma } from "@/generated/prisma";
import { PERIODIC_BUDGET_ITEM } from "@/lib/periodic-purchases";

export type Tx = Prisma.TransactionClient;
export type SourceWallet = { id: string; name: string; accountId: string };

/** Same seeded categories as createWalletTransfer (actions/transactions.ts). */
const TRANSFER_OUT_CATEGORY = "Outgoing Transfer";
const TRANSFER_IN_CATEGORY = "Incoming Transfer";

/** A problem to tell the user about; the caller turns it into `{ error }`. */
export class MoveError extends Error {}

/**
 * Sets money aside for one planned cost: an expense in its category from the
 * wallet (ADR-070), and a deposit whose whole amount is that cost's envelope.
 */
export async function setAsideForCost(tx: Tx, costId: string, amount: number, from: SourceWallet, { date, label }: { date: Date; label: string }) {
  const cost = await tx.recurringExpense.findUnique({ where: { id: costId }, include: { fundingVault: true } });
  const vault = cost?.fundingVault;
  if (!cost?.active || !vault || vault.archivedAt) throw new MoveError("The plan changed. Reopen it and try again.");
  const appCategoryId = cost.appCategoryId ?? vault.fundingCategoryId;
  if (!appCategoryId) throw new MoveError(`Pick a category for ${cost.name} (Vaults › edit) so its share can be recorded.`);
  const transaction = await tx.transaction.create({
    data: {
      amount: -amount,
      date,
      appCategoryId,
      wallet: from.name,
      walletId: from.id,
      note: `Set aside: ${cost.name} (${label})`,
      source: TransactionSource.MANUAL,
    },
  });
  const entry = await tx.vaultEntry.create({
    data: {
      vaultId: vault.id,
      amount,
      date,
      notes: `${cost.name}, from ${label}`,
      sourceAccountId: from.accountId,
      sourceWalletId: from.id,
      transactionId: transaction.id,
      earmarks: { create: [{ recurringExpenseId: cost.id, amount }] },
    },
  });
  return entry.id;
}

/** A paired transfer between wallets; returns its pair id. */
export async function transferTo(tx: Tx, walletId: string, amount: number, from: SourceWallet, { date, label }: { date: Date; label: string }) {
  const [outCat, inCat, to] = await Promise.all([
    tx.appCategory.findUniqueOrThrow({ where: { name: TRANSFER_OUT_CATEGORY }, select: { id: true } }),
    tx.appCategory.findUniqueOrThrow({ where: { name: TRANSFER_IN_CATEGORY }, select: { id: true } }),
    tx.wallet.findUniqueOrThrow({ where: { id: walletId }, select: { id: true, name: true } }),
  ]);
  const transferPairId = crypto.randomUUID();
  const leg = { date, source: TransactionSource.MANUAL, isTransfer: true, transferPairId, note: label };
  await tx.transaction.create({ data: { ...leg, amount: -amount, appCategoryId: outCat.id, wallet: from.name, walletId: from.id } });
  await tx.transaction.create({ data: { ...leg, amount, appCategoryId: inCat.id, wallet: to.name, walletId: to.id } });
  return transferPairId;
}

/** Adds to (or takes from) a category's "Periodic purchases" budget item, which goes once it's empty (ADR-084). */
export async function adjustPeriodicBudget(tx: Tx, appCategoryId: string | null, delta: number) {
  if (!appCategoryId || delta === 0) return;
  const item = await tx.budgetItem.findFirst({ where: { appCategoryId, name: PERIODIC_BUDGET_ITEM } });
  const amount = (item?.amount ?? 0) + delta;
  if (item && amount < 1) await tx.budgetItem.delete({ where: { id: item.id } });
  else if (item) await tx.budgetItem.update({ where: { id: item.id }, data: { amount } });
  else if (amount >= 1) await tx.budgetItem.create({ data: { appCategoryId, name: PERIODIC_BUDGET_ITEM, amount, budgetType: "FIXED" } });
}

type BudgetedCost = { inBudget: boolean; appCategoryId: string | null; estimatedAmount: number; cadenceMonths: number };

/** Puts a cost's monthly part in its category's budget (1) or takes it out (-1). */
export async function budgetForCost(tx: Tx, cost: BudgetedCost, sign: 1 | -1) {
  if (cost.inBudget) await adjustPeriodicBudget(tx, cost.appCategoryId, sign * Math.round(cost.estimatedAmount / Math.max(1, cost.cadenceMonths)));
}
