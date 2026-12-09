"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { IncomeKind, IncomeReceiptStatus, TransactionSource, type Prisma } from "@/generated/prisma";
import { parseISODate } from "@/lib/form-format";
import { rulesError } from "@/lib/income-display";
import { fundingChunks } from "@/lib/vault-allocation";

// Declared income (ADR-069). Nothing here moves money unless the user
// approved a split: approveIncome writes the receipt and, per approved line,
// a categorized expense into a vault (ADR-070) or a paired transfer.

type Result = { error?: string };

const PATHS = ["/income", "/overview", "/vaults", "/loans", "/expenses"] as const;

function revalidateAll() {
  for (const path of PATHS) revalidatePath(path);
}

/** Same seeded categories as createWalletTransfer (actions/transactions.ts). */
const TRANSFER_OUT_CATEGORY = "Outgoing Transfer";
const TRANSFER_IN_CATEGORY = "Incoming Transfer";

/** "YYYY-MM-DD" → the stored form of that calendar day (UTC noon, see income-display). */
function storedDayFromISO(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)) : null;
}

export type IncomeRuleInput = { target: string | null; percent: number };

export type IncomeScheduleInput = {
  name: string;
  kind: IncomeKind;
  amount: number;
  firstDate: string;
  cadenceMonths: number | null;
  walletId: string;
  rules: IncomeRuleInput[];
};

function scheduleError(input: IncomeScheduleInput): string | null {
  if (!input.name.trim()) return "Give the income a name.";
  if (!(input.amount > 0)) return "Add the amount you expect.";
  if (!storedDayFromISO(input.firstDate)) return "Pick the date you expect it.";
  if (!input.walletId) return "Pick the wallet it lands in.";
  if (input.rules.some((r) => r.target === `wallet:${input.walletId}`)) return "The split can't send money to the wallet it lands in.";
  return rulesError(input.rules);
}

function ruleRows(rules: IncomeRuleInput[]) {
  return rules.map((r, i) => {
    const [kind, id] = (r.target ?? "").split(":");
    return { percent: r.percent, sortOrder: i, vaultId: kind === "vault" ? id : null, walletId: kind === "wallet" ? id : null };
  });
}

function scheduleData(input: IncomeScheduleInput) {
  return {
    name: input.name.trim(),
    kind: input.kind,
    amount: input.amount,
    firstDate: storedDayFromISO(input.firstDate) as Date,
    cadenceMonths: input.cadenceMonths && input.cadenceMonths > 0 ? input.cadenceMonths : null,
    walletId: input.walletId,
  };
}

export async function createIncomeSchedule(input: IncomeScheduleInput): Promise<Result> {
  const error = scheduleError(input);
  if (error) return { error };
  await db.incomeSchedule.create({ data: { ...scheduleData(input), rules: { create: ruleRows(input.rules) } } });
  revalidateAll();
  return {};
}

/** Edits the schedule and replaces its split. Past receipts and their moves stay. */
export async function updateIncomeSchedule(id: string, input: IncomeScheduleInput): Promise<Result> {
  const error = scheduleError(input);
  if (error) return { error };
  await db.$transaction([
    db.incomeAllocationRule.deleteMany({ where: { scheduleId: id } }),
    db.incomeSchedule.update({ where: { id }, data: { ...scheduleData(input), rules: { create: ruleRows(input.rules) } } }),
  ]);
  revalidateAll();
  return {};
}

/** Deletes a schedule with nothing received yet; one with history is stopped instead. */
export async function deleteIncomeSchedule(id: string): Promise<Result> {
  const received = await db.incomeReceipt.count({ where: { scheduleId: id, status: IncomeReceiptStatus.RECEIVED } });
  if (received > 0) return { error: "It has received income in its history. Stop expecting it instead." };
  await db.incomeSchedule.delete({ where: { id } });
  revalidateAll();
  return {};
}

/** "Not this time": this occurrence is skipped, later ones stay planned. */
export async function skipIncome(scheduleId: string, dueOn: string): Promise<Result> {
  const due = storedDayFromISO(dueOn);
  if (!due) return { error: "Unknown date." };
  await db.incomeReceipt.upsert({
    where: { scheduleId_dueOn: { scheduleId, dueOn: due } },
    create: { scheduleId, dueOn: due, status: IncomeReceiptStatus.SKIPPED },
    update: { status: IncomeReceiptStatus.SKIPPED },
  });
  revalidateAll();
  return {};
}

/** "I don't get it anymore": nothing is expected from today on; this occurrence is skipped. */
export async function stopIncome(scheduleId: string, dueOn: string | null, today: string): Promise<Result> {
  const end = storedDayFromISO(today);
  if (!end) return { error: "Unknown date." };
  const due = dueOn ? storedDayFromISO(dueOn) : null;
  await db.$transaction([
    db.incomeSchedule.update({ where: { id: scheduleId }, data: { endedOn: end } }),
    ...(due
      ? [
          db.incomeReceipt.upsert({
            where: { scheduleId_dueOn: { scheduleId, dueOn: due } },
            create: { scheduleId, dueOn: due, status: IncomeReceiptStatus.SKIPPED },
            update: { status: IncomeReceiptStatus.SKIPPED },
          }),
        ]
      : []),
  ]);
  revalidateAll();
  return {};
}

export type ApproveIncomeInput = {
  scheduleId: string;
  dueOn: string;
  amount: number;
  receivedOn: string;
  signal: { source: "transaction" | "entry"; id: string } | null;
  /** Approved lines only (unticked lines stay free). */
  lines: { ruleId: string; amount: number }[];
  /** Expect `amount` for the next occurrences too. */
  updateExpected: boolean;
};

type Tx = Prisma.TransactionClient;
type Landing = { id: string; name: string; accountId: string; scheduleName: string };
type Move = { receiptId: string; targetId: string; amount: number; date: Date };

class SplitError extends Error {}

/**
 * A vault line leaves the landing wallet as a real expense, like a
 * wallet-funded contribution (ADR-045): the money counts as spent when it is
 * set aside. It is recorded under the category of the recurring expenses it
 * ends up covering, one entry per category, and anything else under the
 * vault's funding category (ADR-070).
 */
async function moveToVault(tx: Tx, { receiptId, targetId: vaultId, amount, date }: Move, from: Landing) {
  const vault = await tx.vault.findUniqueOrThrow({
    where: { id: vaultId },
    select: {
      name: true,
      fundingCategoryId: true,
      entries: { select: { amount: true } },
      recurringExpenses: {
        where: { active: true },
        select: { id: true, name: true, estimatedAmount: true, nextDueDate: true, vaultPriority: true, appCategoryId: true },
      },
    },
  });
  const balance = vault.entries.reduce((s, e) => s + e.amount, 0);
  const chunks = fundingChunks(balance, amount, vault.recurringExpenses, vault.fundingCategoryId);
  if (chunks.some((c) => !c.categoryId)) {
    throw new SplitError(`Pick a funding category for the ${vault.name} vault (Vaults › edit) so its share can be recorded.`);
  }
  for (const chunk of chunks) {
    const transaction = await tx.transaction.create({
      data: {
        amount: -chunk.amount,
        date,
        appCategoryId: chunk.categoryId,
        wallet: from.name,
        walletId: from.id,
        note: `Moved to vault: ${vault.name} (${from.scheduleName})`,
        source: TransactionSource.MANUAL,
      },
    });
    const entry = await tx.vaultEntry.create({
      data: {
        vaultId,
        amount: chunk.amount,
        date,
        notes: `From ${from.scheduleName}`,
        sourceAccountId: from.accountId,
        sourceWalletId: from.id,
        transactionId: transaction.id,
      },
    });
    await tx.incomeAllocation.create({ data: { receiptId, amount: chunk.amount, vaultEntryId: entry.id } });
  }
}

async function moveToWallet(tx: Tx, { receiptId, targetId: walletId, amount, date }: Move, from: Landing) {
  const [outCat, inCat, to] = await Promise.all([
    tx.appCategory.findUniqueOrThrow({ where: { name: TRANSFER_OUT_CATEGORY }, select: { id: true } }),
    tx.appCategory.findUniqueOrThrow({ where: { name: TRANSFER_IN_CATEGORY }, select: { id: true } }),
    tx.wallet.findUniqueOrThrow({ where: { id: walletId }, select: { id: true, name: true } }),
  ]);
  const transferPairId = crypto.randomUUID();
  const leg = { date, source: TransactionSource.MANUAL, isTransfer: true, transferPairId, note: `${from.scheduleName} split` };
  await tx.transaction.create({ data: { ...leg, amount: -amount, appCategoryId: outCat.id, wallet: from.name, walletId: from.id } });
  await tx.transaction.create({ data: { ...leg, amount, appCategoryId: inCat.id, wallet: to.name, walletId: to.id } });
  await tx.incomeAllocation.create({ data: { receiptId, amount, transferPairId } });
}

function approveError(input: ApproveIncomeInput, dueOn: Date | null, receivedOn: Date | null): string | null {
  if (!dueOn || !receivedOn) return "Pick the date it landed.";
  if (!(input.amount > 0)) return "Add the amount that landed.";
  if (input.lines.some((l) => !(l.amount > 0))) return "Every ticked line needs an amount.";
  const moved = input.lines.reduce((s, l) => s + l.amount, 0);
  if (moved > input.amount) return "The split moves more than what landed.";
  return null;
}

/** Records the occurrence as received and makes the approved moves, all or nothing. */
export async function approveIncome(input: ApproveIncomeInput): Promise<Result> {
  const dueOn = storedDayFromISO(input.dueOn);
  // Ledger rows store local noon (ADR-055).
  const receivedOn = parseISODate(input.receivedOn);
  const error = approveError(input, dueOn, receivedOn);
  if (error) return { error };
  const schedule = await db.incomeSchedule.findUniqueOrThrow({
    where: { id: input.scheduleId },
    include: { wallet: { select: { id: true, name: true, accountId: true } }, rules: true },
  });
  const from: Landing = { ...schedule.wallet, scheduleName: schedule.name };
  const rules = new Map(schedule.rules.map((r) => [r.id, r]));
  if (input.lines.some((l) => !rules.has(l.ruleId))) return { error: "The split changed. Reopen it and try again." };

  try {
    await approveMoves(input, { dueOn: dueOn as Date, receivedOn: receivedOn as Date, schedule, from, rules });
  } catch (err) {
    if (err instanceof SplitError) return { error: err.message };
    throw err;
  }
  revalidateAll();
  return {};
}

type ApproveContext = {
  dueOn: Date;
  receivedOn: Date;
  schedule: { id: string };
  from: Landing;
  rules: Map<string, { vaultId: string | null; walletId: string | null }>;
};

/** The receipt and every approved move, in one transaction: all or nothing. */
async function approveMoves(input: ApproveIncomeInput, { dueOn, receivedOn, schedule, from, rules }: ApproveContext) {
  await db.$transaction(async (tx) => {
    const receipt = await tx.incomeReceipt.upsert({
      where: { scheduleId_dueOn: { scheduleId: schedule.id, dueOn } },
      create: {
        scheduleId: schedule.id,
        dueOn,
        status: IncomeReceiptStatus.RECEIVED,
        amount: input.amount,
        receivedOn,
        transactionId: input.signal?.source === "transaction" ? input.signal.id : null,
        accountEntryId: input.signal?.source === "entry" ? input.signal.id : null,
      },
      update: { status: IncomeReceiptStatus.RECEIVED, amount: input.amount, receivedOn },
    });
    for (const line of input.lines) {
      const rule = rules.get(line.ruleId);
      const move = { receiptId: receipt.id, amount: line.amount, date: receivedOn };
      if (rule?.vaultId) await moveToVault(tx, { ...move, targetId: rule.vaultId }, from);
      else if (rule?.walletId) await moveToWallet(tx, { ...move, targetId: rule.walletId }, from);
    }
    if (input.updateExpected) await tx.incomeSchedule.update({ where: { id: schedule.id }, data: { amount: input.amount } });
  });
}
