"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { VaultKind, VaultGoalType, TransactionSource } from "@/generated/prisma";
import { earmarksForEntry } from "@/lib/queries/vault-envelopes";
import { appToday, appTodayStored, utcDayNumber } from "@/lib/financial-period-utils";
import { PERIODIC_BUDGET_ITEM, PERIODIC_VAULT } from "@/lib/periodic-purchases";

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function computeBalance(vaultId: string): Promise<number> {
  const result = await db.vaultEntry.aggregate({
    where: { vaultId },
    _sum: { amount: true },
  });
  return result._sum.amount ?? 0;
}

function revalidateVaultPaths() {
  revalidatePath("/vaults");
  revalidatePath("/overview");
  revalidatePath("/loans");
}

function revalidateExpensesPaths() {
  revalidatePath("/expenses");
  revalidatePath("/trends");
}

// ─── Vault CRUD ───────────────────────────────────────────────────────────────

export async function createVault(data: {
  name: string;
  kind?: VaultKind;
  goalType: VaultGoalType;
  targetAmount?: number | null;
  targetDate?: Date | null;
  color?: string | null;
  notes?: string | null;
  fundingCategoryId?: string | null;
}) {
  if (data.goalType === "FIXED_DEADLINE") {
    if (!data.targetAmount || data.targetAmount <= 0) {
      throw new Error(
        "FIXED_DEADLINE vaults require a targetAmount greater than 0.",
      );
    }
    if (!data.targetDate) {
      throw new Error("FIXED_DEADLINE vaults require a targetDate.");
    }
    // Day comparison in APP_TIME_ZONE terms (ADR-081).
    if (utcDayNumber(data.targetDate) <= utcDayNumber(appToday())) {
      throw new Error("targetDate must be in the future.");
    }
  }

  await db.vault.create({
    data: {
      name: data.name,
      kind: data.kind ?? "LEISURE",
      goalType: data.goalType,
      targetAmount: data.targetAmount ?? null,
      targetDate: data.targetDate ?? null,
      color: data.color ?? null,
      notes: data.notes ?? null,
      fundingCategoryId: data.fundingCategoryId ?? null,
    },
  });

  revalidateVaultPaths();
}

type VaultUpdate = {
  name?: string;
  kind?: VaultKind;
  goalType?: VaultGoalType;
  targetAmount?: number | null;
  targetDate?: Date | null;
  color?: string | null;
  notes?: string | null;
  fundingCategoryId?: string | null;
};

/** A deadline vault, as it will be after the update, needs a target and a date. */
function assertDeadlineFields(
  data: VaultUpdate,
  existing: { goalType: VaultGoalType; targetAmount: number | null; targetDate: Date | null },
) {
  if ((data.goalType ?? existing.goalType) !== "FIXED_DEADLINE") return;
  const target = "targetAmount" in data ? data.targetAmount : existing.targetAmount;
  const date = "targetDate" in data ? data.targetDate : existing.targetDate;
  if (!target || target <= 0) {
    throw new Error("FIXED_DEADLINE vaults require a targetAmount greater than 0.");
  }
  if (!date) throw new Error("FIXED_DEADLINE vaults require a targetDate.");
}

/** Only the keys the caller passed (`undefined` keeps the stored value). */
function vaultUpdateData(data: VaultUpdate): VaultUpdate {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) as VaultUpdate;
}

export async function updateVault(id: string, data: VaultUpdate) {
  const existing = await db.vault.findUniqueOrThrow({ where: { id } });
  assertDeadlineFields(data, existing);
  await db.vault.update({ where: { id }, data: vaultUpdateData(data) });
  revalidateVaultPaths();
}

/**
 * Archives a vault. The periodic purchases vault (ADR-084) also takes back
 * what it added: its recurring expenses stop and the "Periodic purchases"
 * budget items go, so the budget and the planned saving are as before.
 */
export async function archiveVault(id: string) {
  await db.$transaction(async (tx) => {
    const vault = await tx.vault.update({ where: { id }, data: { archivedAt: new Date() } });
    if (vault.name !== PERIODIC_VAULT) return;
    await tx.recurringExpense.updateMany({ where: { fundingVaultId: id }, data: { active: false } });
    await tx.budgetItem.deleteMany({ where: { name: PERIODIC_BUDGET_ITEM } });
  });

  revalidateVaultPaths();
  revalidateExpensesPaths();
}

// ─── Vault entries ────────────────────────────────────────────────────────────

/**
 * Creates a real, categorized Transaction (negative amount) alongside the
 * VaultEntry, linked via transactionId — the wallet's balance drops through
 * the normal transaction sum, same as any other spend.
 */
async function fundContributionFromWallet(
  vaultId: string,
  amount: number,
  entryDate: Date,
  funding: { walletId: string; appCategoryId: string; notes?: string },
) {
  const { walletId, appCategoryId, notes } = funding;
  const [wallet, vault] = await Promise.all([
    db.wallet.findUniqueOrThrow({
      where: { id: walletId },
      select: { accountId: true, name: true },
    }),
    db.vault.findUniqueOrThrow({
      where: { id: vaultId },
      select: { name: true },
    }),
  ]);
  // Default the ledger-visible note when the user didn't type one — a
  // categorized transaction with a blank note reads ambiguously in the
  // Expenses ledger otherwise. VaultEntry.notes (below) stays whatever the
  // user actually typed, unaffected — the vault's own history view already
  // has the vault name as its heading.
  const transactionNote = notes?.trim() ? notes : `Moved to vault: ${vault.name}`;

  await db.$transaction(async (tx) => {
    const transaction = await tx.transaction.create({
      data: {
        amount: -amount,
        date: entryDate,
        appCategoryId,
        wallet: wallet.name,
        walletId,
        note: transactionNote,
        source: TransactionSource.MANUAL,
      },
    });
    const earmarks = await earmarksForEntry(tx, vaultId, amount);
    await tx.vaultEntry.create({
      data: {
        vaultId,
        amount,
        date: entryDate,
        notes: notes ?? null,
        sourceAccountId: wallet.accountId,
        sourceWalletId: walletId,
        transactionId: transaction.id,
        earmarks: { create: earmarks },
      },
    });
  });

  revalidateVaultPaths();
  revalidateExpensesPaths();
}

/**
 * Two ways to fund a contribution:
 *
 * - walletId + appCategoryId: creates a real, categorized Transaction
 *   (negative amount) alongside the VaultEntry, linked via transactionId.
 *   The wallet's balance drops through the normal transaction sum — this
 *   money genuinely left the wallet for a purpose, same as any other spend.
 * - sourceAccountId only (legacy/notional): no Transaction is created;
 *   sourceWalletId defaults to the account's savingsWalletId and is
 *   subtracted as an "earmarked out" adjustment (wallet-balance-utils.ts).
 *   Kept for entries with no specific wallet/category to attribute to.
 *
 * Withdrawals never create a Transaction (out of scope — money leaving a
 * vault back to a wallet isn't a categorized expense).
 */
export async function addVaultEntry(
  vaultId: string,
  amount: number,
  opts?: {
    date?: Date;
    notes?: string;
    sourceAccountId?: string | null;
    walletId?: string | null;
    appCategoryId?: string | null;
  },
) {
  const { date, notes, sourceAccountId, walletId, appCategoryId } = opts ?? {};

  // Reject withdrawal that would drive balance negative
  if (amount < 0) {
    const balance = await computeBalance(vaultId);
    if (balance + amount < 0) {
      throw new Error(
        `Withdrawal of ${Math.abs(amount)} would exceed current balance of ${balance}.`,
      );
    }
  }

  const entryDate = date ?? appTodayStored();

  if (walletId && appCategoryId && amount > 0) {
    await fundContributionFromWallet(vaultId, amount, entryDate, { walletId, appCategoryId, notes });
    return;
  }

  let sourceWalletId: string | null = null;
  if (sourceAccountId) {
    const account = await db.savingsAccount.findUniqueOrThrow({
      where: { id: sourceAccountId },
      select: { savingsWalletId: true },
    });
    sourceWalletId = account.savingsWalletId;
  }

  await db.$transaction(async (tx) => {
    const earmarks = await earmarksForEntry(tx, vaultId, amount);
    await tx.vaultEntry.create({
      data: {
        vaultId,
        amount,
        date: entryDate,
        notes: notes ?? null,
        sourceAccountId: sourceAccountId ?? null,
        sourceWalletId,
        earmarks: { create: earmarks },
      },
    });
  });

  revalidateVaultPaths();
}

/**
 * Deletes a vault entry. If it funded a real Transaction (wallet + category
 * contribution), deletes that too — otherwise the wallet balance stays
 * short the amount even though the vault no longer claims it.
 */
export async function deleteVaultEntry(id: string) {
  const entry = await db.vaultEntry.findUniqueOrThrow({
    where: { id },
    select: { transactionId: true },
  });

  await db.$transaction(async (tx) => {
    // An income split's record of this move goes with it (ADR-074).
    await tx.incomeAllocation.deleteMany({ where: { vaultEntryId: id } });
    await tx.vaultEntry.delete({ where: { id } });
    if (entry.transactionId) {
      await tx.transaction.delete({ where: { id: entry.transactionId } });
    }
  });

  revalidateVaultPaths();
  if (entry.transactionId) revalidateExpensesPaths();
}
