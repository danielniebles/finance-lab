"use server";

import { revalidatePath } from "next/cache";
import { budgetForCost } from "@/lib/cost-moves";
import { db } from "@/lib/db";
import { rollCycle } from "@/lib/recurring-utils";
import { reprioritize } from "@/lib/vault-allocation";
import { earmarksForEntry } from "@/lib/queries/vault-envelopes";
import { appTodayStored } from "@/lib/financial-period-utils";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function revalidatePaths() {
  revalidatePath("/vaults");
  revalidatePath("/overview");
}

/**
 * The Advisor still proposes recurring expenses with a free-text category;
 * link it to the matching category when the name matches one (ADR-050).
 */
async function categoryIdForLabel(label: string | null | undefined): Promise<string | null> {
  const name = label?.trim();
  if (!name) return null;
  const match = await db.appCategory.findFirst({
    where: { isTransfer: false, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  return match?.id ?? null;
}

function validateNewRecurring(data: { name: string; estimatedAmount: number; cadenceMonths: number; nextDueDate: Date }) {
  if (!data.name || data.name.trim() === "") throw new Error("name is required.");
  if (!data.estimatedAmount || data.estimatedAmount <= 0) throw new Error("estimatedAmount must be greater than 0.");
  if (!data.cadenceMonths || data.cadenceMonths < 1) throw new Error("cadenceMonths must be at least 1.");
  if (!(data.nextDueDate instanceof Date) || isNaN(data.nextDueDate.getTime())) {
    throw new Error("nextDueDate must be a valid date.");
  }
}

type RecurringUpdate = {
  name?: string;
  estimatedAmount?: number;
  cadenceMonths?: number;
  nextDueDate?: Date;
  category?: string | null;
  appCategoryId?: string | null;
  fundingVaultId?: string | null;
  active?: boolean;
  notes?: string | null;
};

function validateRecurringUpdate(data: RecurringUpdate) {
  if (data.estimatedAmount !== undefined && data.estimatedAmount <= 0) {
    throw new Error("estimatedAmount must be greater than 0.");
  }
  if (data.cadenceMonths !== undefined && data.cadenceMonths < 1) {
    throw new Error("cadenceMonths must be at least 1.");
  }
  if (data.nextDueDate !== undefined && (!(data.nextDueDate instanceof Date) || isNaN(data.nextDueDate.getTime()))) {
    throw new Error("nextDueDate must be a valid date.");
  }
}

/** Prisma skips `undefined` fields, so only the keys the caller passed change. */
function recurringUpdateData(data: RecurringUpdate): RecurringUpdate {
  return { ...data, name: data.name?.trim() };
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

export async function createRecurringExpense(data: {
  name: string;
  estimatedAmount: number;
  cadenceMonths: number;
  nextDueDate: Date;
  category?: string | null;
  appCategoryId?: string | null;
  fundingVaultId?: string | null;
  notes?: string | null;
}) {
  validateNewRecurring(data);

  await db.recurringExpense.create({
    data: {
      name: data.name.trim(),
      estimatedAmount: data.estimatedAmount,
      cadenceMonths: data.cadenceMonths,
      nextDueDate: data.nextDueDate,
      category: data.category ?? null,
      appCategoryId: data.appCategoryId ?? (await categoryIdForLabel(data.category)),
      fundingVaultId: data.fundingVaultId ?? null,
      notes: data.notes ?? null,
    },
  });

  revalidatePaths();
}

export async function updateRecurringExpense(id: string, data: RecurringUpdate) {
  validateRecurringUpdate(data);
  const current = await db.recurringExpense.findUniqueOrThrow({ where: { id } });
  // A manual place belongs to one vault's order; moving vaults starts over by due date.
  const movedVault = data.fundingVaultId !== undefined && data.fundingVaultId !== current.fundingVaultId;
  await db.$transaction(async (tx) => {
    const updated = await tx.recurringExpense.update({
      where: { id },
      data: { ...recurringUpdateData(data), ...(movedVault ? { vaultPriority: null } : {}) },
    });
    // Its category's budget follows its monthly part (ADR-084).
    if (current.active) await budgetForCost(tx, current, -1);
    if (updated.active) await budgetForCost(tx, updated, 1);
  });
  revalidatePaths();
}

// ─── Coverage order + skip (ADR-070) ──────────────────────────────────────────

/** Moves an expense one place up or down its funding vault's coverage order. */
export async function moveRecurringPriority(id: string, direction: "up" | "down") {
  const expense = await db.recurringExpense.findUniqueOrThrow({ where: { id }, select: { fundingVaultId: true } });
  if (!expense.fundingVaultId) throw new Error("This expense has no funding vault.");
  const siblings = await db.recurringExpense.findMany({
    where: { fundingVaultId: expense.fundingVaultId, active: true },
    select: { id: true, name: true, estimatedAmount: true, nextDueDate: true, vaultPriority: true },
  });
  const order = reprioritize(siblings, id, direction);
  await db.$transaction(
    [...order.entries()].map(([siblingId, vaultPriority]) =>
      db.recurringExpense.update({ where: { id: siblingId }, data: { vaultPriority } }),
    ),
  );
  revalidatePaths();
}

/**
 * "Not this time": rolls the expense to its next cycle without paying, so
 * its share of the vault frees up for the others. Logged as a 0 payment.
 */
export async function skipRecurringCycle(id: string) {
  await db.$transaction(async (tx) => {
    const expense = await tx.recurringExpense.findUniqueOrThrow({ where: { id } });
    await tx.recurringExpensePayment.create({
      data: { recurringExpenseId: id, amount: 0, dueDate: expense.nextDueDate, notes: "Skipped" },
    });
    await tx.recurringExpense.update({
      where: { id },
      data: { nextDueDate: rollCycle(expense.nextDueDate, expense.cadenceMonths) },
    });
  });
  revalidatePaths();
}

export async function deleteRecurringExpense(id: string) {
  await db.$transaction(async (tx) => {
    const expense = await tx.recurringExpense.delete({ where: { id } });
    if (expense.active) await budgetForCost(tx, expense, -1);
  });
  revalidatePaths();
}

// ─── Payment (atomic) ─────────────────────────────────────────────────────────

export async function payRecurringExpense(
  id: string,
  {
    amount,
    fromVaultId,
  }: {
    amount: number;
    fromVaultId?: string;
  },
) {
  if (!amount || amount <= 0) {
    throw new Error("amount must be greater than 0.");
  }

  await db.$transaction(async (tx) => {
    // 1. Fetch the recurring expense
    const expense = await tx.recurringExpense.findUniqueOrThrow({
      where: { id },
    });

    const currentNextDueDate = expense.nextDueDate;
    const newNextDueDate = rollCycle(currentNextDueDate, expense.cadenceMonths);

    let vaultEntryId: string | null = null;

    // 2. If fromVaultId: create a vault withdrawal entry
    if (fromVaultId) {
      // Check balance before withdrawing
      const agg = await tx.vaultEntry.aggregate({
        where: { vaultId: fromVaultId },
        _sum: { amount: true },
      });
      const balance = agg._sum.amount ?? 0;
      if (balance + -amount < 0) {
        throw new Error(
          `Withdrawal of ${amount} would exceed current vault balance of ${balance}.`,
        );
      }

      // Out of the paid expense's envelope first (ADR-072).
      const earmarks = await earmarksForEntry(tx, fromVaultId, -amount, id);
      const entry = await tx.vaultEntry.create({
        data: {
          vaultId: fromVaultId,
          amount: -amount,
          date: appTodayStored(),
          notes: `Payment for: ${expense.name}`,
          earmarks: { create: earmarks },
        },
      });
      vaultEntryId = entry.id;
    }

    // 3. Create the payment record
    await tx.recurringExpensePayment.create({
      data: {
        recurringExpenseId: id,
        amount,
        dueDate: currentNextDueDate,
        paidAt: new Date(),
        vaultEntryId,
      },
    });

    // 4. Roll the cycle forward
    await tx.recurringExpense.update({
      where: { id },
      data: { nextDueDate: newNextDueDate },
    });
  });

  revalidatePaths();
}

/**
 * Takes back an expense's latest Pay or Skip: deletes the payment and its
 * vault withdrawal (its earmarks go with it, so the money is back in the
 * envelope) and puts the due date back to the one it was for. `paymentId`
 * must still be the latest, so a stale dialog can't undo an older one.
 */
export async function undoRecurringPayment(id: string, paymentId: string) {
  await db.$transaction(async (tx) => {
    const last = await tx.recurringExpensePayment.findFirst({
      where: { recurringExpenseId: id },
      orderBy: { paidAt: "desc" },
    });
    if (!last || last.id !== paymentId) {
      throw new Error("Only the latest payment can be undone. Reopen the expense and try again.");
    }
    await tx.recurringExpensePayment.delete({ where: { id: last.id } });
    if (last.vaultEntryId) {
      // deleteMany: the withdrawal may already be gone from the vault ledger.
      await tx.vaultEntry.deleteMany({ where: { id: last.vaultEntryId } });
    }
    await tx.recurringExpense.update({ where: { id }, data: { nextDueDate: last.dueDate } });
  });

  revalidatePaths();
}
