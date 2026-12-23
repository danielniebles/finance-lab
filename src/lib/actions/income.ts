"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { IncomeKind, IncomeReceiptStatus, TransactionSource, type Prisma } from "@/generated/prisma";
import { MoveError, setAsideForCost, transferTo } from "@/lib/cost-moves";
import { parseISODate } from "@/lib/form-format";
import { ledgerEffect, rulesError, type RuleDraft } from "@/lib/income-display";
import { fundingChunks } from "@/lib/vault-allocation";
import { loadVaultEnvelopes } from "@/lib/queries/vault-envelopes";

// Declared income (ADR-069). Nothing here moves money unless the user
// approved a split: approveIncome writes the receipt and, per approved line,
// a categorized expense into a vault (ADR-070), a paired transfer, or a
// payment recorded as an expense (ADR-092).

type Result = { error?: string };

const PATHS = ["/income", "/overview", "/vaults", "/loans", "/expenses"] as const;

function revalidateAll() {
  for (const path of PATHS) revalidatePath(path);
}

/** Category of income logged from /income (the one manual income uses). */
const INCOME_CATEGORY = "Income";

/** "YYYY-MM-DD" → the stored form of that calendar day (UTC noon, see income-display). */
function storedDayFromISO(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)) : null;
}

export type IncomeRuleInput = RuleDraft;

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
  return rulesError(input.rules, input.amount);
}

function ruleRows(rules: IncomeRuleInput[]) {
  return rules.map((r, i) => {
    if (r.payment) {
      return { percent: 0, sortOrder: i, name: r.payment.name.trim(), amount: Math.round(r.payment.amount), appCategoryId: r.payment.categoryId };
    }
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

/**
 * Undo a received or skipped occurrence (ADR-074): the split's vault entries
 * and their transactions, its transfers, its payments and the receipt go; the occurrence is
 * pending again (Landed while its income transaction still matches). The
 * income transaction itself stays: that money did land.
 */
export async function reopenIncome(receiptId: string): Promise<Result> {
  await db.$transaction(async (tx) => {
    const allocations = await tx.incomeAllocation.findMany({
      where: { receiptId },
      select: { vaultEntryId: true, transferPairId: true, transactionId: true, vaultEntry: { select: { transactionId: true } } },
    });
    const entryIds = allocations.flatMap((a) => (a.vaultEntryId ? [a.vaultEntryId] : []));
    const movedTxIds = allocations.flatMap((a) => [a.vaultEntry?.transactionId, a.transactionId].filter((id): id is string => !!id));
    const pairIds = allocations.flatMap((a) => (a.transferPairId ? [a.transferPairId] : []));
    await tx.vaultEntry.deleteMany({ where: { id: { in: entryIds } } });
    await tx.transaction.deleteMany({ where: { OR: [{ id: { in: movedTxIds } }, { transferPairId: { in: pairIds } }] } });
    await tx.incomeReceipt.delete({ where: { id: receiptId } });
  });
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
  /** Costs that come back, covered by date (ADR-093): only a prima, bonus or other extra sends them. */
  costs?: { id: string; amount: number }[];
  /** The rest, moved to the savings wallet when it lands in another one. */
  savings?: { walletId: string; amount: number } | null;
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
 * set aside. It fills the vault's expense envelopes like any deposit
 * (ADR-072) and is recorded under each envelope's expense category, one
 * entry per category, and anything else under the vault's funding category
 * (ADR-070).
 */
async function moveToVault(tx: Tx, { receiptId, targetId: vaultId, amount, date }: Move, from: Landing) {
  const { vault, lines } = await loadVaultEnvelopes(tx, vaultId);
  if (vault.archivedAt) throw new SplitError(`${vault.name} is archived. Reopen the split and try again.`);
  const chunks = fundingChunks(amount, lines, vault.fundingCategoryId);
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
        earmarks: { create: chunk.earmarks.map((e) => ({ recurringExpenseId: e.id, amount: e.amount })) },
      },
    });
    await tx.incomeAllocation.create({ data: { receiptId, amount: chunk.amount, vaultEntryId: entry.id } });
  }
}

async function moveToWallet(tx: Tx, { receiptId, targetId: walletId, amount, date }: Move, from: Landing) {
  const transferPairId = await transferTo(tx, walletId, amount, from, { date, label: `${from.scheduleName} split` });
  await tx.incomeAllocation.create({ data: { receiptId, amount, transferPairId } });
}

type PaymentRule = { name: string | null; appCategoryId: string | null };

/** A payment line is an ordinary expense out of the landing wallet (ADR-092). */
async function recordPayment(tx: Tx, { receiptId, amount, date }: Omit<Move, "targetId">, rule: PaymentRule, from: Landing) {
  const transaction = await tx.transaction.create({
    data: {
      amount: -amount,
      date,
      appCategoryId: rule.appCategoryId,
      wallet: from.name,
      walletId: from.id,
      note: rule.name,
      source: TransactionSource.MANUAL,
    },
  });
  await tx.incomeAllocation.create({ data: { receiptId, amount, transactionId: transaction.id } });
}

function approveError(input: ApproveIncomeInput, dueOn: Date | null, receivedOn: Date | null): string | null {
  if (!dueOn || !receivedOn) return "Pick the date it landed.";
  if (!(input.amount > 0)) return "Add the amount that landed.";
  const moves = [...input.lines, ...(input.costs ?? []), ...(input.savings ? [input.savings] : [])];
  if (moves.some((l) => !(l.amount > 0))) return "Every ticked line needs an amount.";
  const moved = moves.reduce((s, l) => s + l.amount, 0);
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
    if (err instanceof SplitError || err instanceof MoveError) return { error: err.message };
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
  rules: Map<string, PaymentRule & { vaultId: string | null; walletId: string | null }>;
};

/**
 * The income itself in the ledger (ADR-073): log it in the landing wallet
 * when nothing was matched, or bring the matched transaction to the amount
 * that landed. Account entries are left as they are.
 */
async function recordLanding(tx: Tx, input: ApproveIncomeInput, receivedOn: Date, from: Landing) {
  const signal = input.signal;
  if (signal?.source === "entry") return { transactionId: null, accountEntryId: signal.id };
  const matched = signal ? await tx.transaction.findUniqueOrThrow({ where: { id: signal.id }, select: { id: true, amount: true } }) : null;
  const effect = ledgerEffect(matched && { source: "transaction", amount: matched.amount }, input.amount);
  if (matched) {
    if (effect.kind === "update") await tx.transaction.update({ where: { id: matched.id }, data: { amount: input.amount } });
    return { transactionId: matched.id, accountEntryId: null };
  }
  const category = await tx.appCategory.findUnique({ where: { name: INCOME_CATEGORY }, select: { id: true } });
  if (!category) throw new SplitError(`Add an "${INCOME_CATEGORY}" category (Settings › Categories) so the income can be logged.`);
  const created = await tx.transaction.create({
    data: {
      amount: input.amount,
      date: receivedOn,
      appCategoryId: category.id,
      wallet: from.name,
      walletId: from.id,
      note: from.scheduleName,
      source: TransactionSource.MANUAL,
    },
  });
  return { transactionId: created.id, accountEntryId: null };
}

/** An extra's known costs, each into its own envelope, and what goes to savings (ADR-093). */
async function moveExtra(tx: Tx, input: ApproveIncomeInput, { receiptId, date }: Pick<Move, "receiptId" | "date">, from: Landing) {
  for (const cost of input.costs ?? []) {
    const vaultEntryId = await setAsideForCost(tx, cost.id, cost.amount, from, { date, label: from.scheduleName });
    await tx.incomeAllocation.create({ data: { receiptId, amount: cost.amount, vaultEntryId } });
  }
  const { savings } = input;
  if (savings && savings.walletId !== from.id) await moveToWallet(tx, { receiptId, targetId: savings.walletId, amount: savings.amount, date }, from);
}

/** The receipt, the income in the ledger and every approved move, in one transaction: all or nothing. */
async function approveMoves(input: ApproveIncomeInput, { dueOn, receivedOn, schedule, from, rules }: ApproveContext) {
  await db.$transaction(async (tx) => {
    const ledger = await recordLanding(tx, input, receivedOn, from);
    const receipt = await tx.incomeReceipt.upsert({
      where: { scheduleId_dueOn: { scheduleId: schedule.id, dueOn } },
      create: { scheduleId: schedule.id, dueOn, status: IncomeReceiptStatus.RECEIVED, amount: input.amount, receivedOn, ...ledger },
      update: { status: IncomeReceiptStatus.RECEIVED, amount: input.amount, receivedOn, ...ledger },
    });
    for (const line of input.lines) {
      const rule = rules.get(line.ruleId);
      const move = { receiptId: receipt.id, amount: line.amount, date: receivedOn };
      if (rule?.vaultId) await moveToVault(tx, { ...move, targetId: rule.vaultId }, from);
      else if (rule?.walletId) await moveToWallet(tx, { ...move, targetId: rule.walletId }, from);
      else if (rule?.appCategoryId) await recordPayment(tx, move, rule, from);
    }
    await moveExtra(tx, input, { receiptId: receipt.id, date: receivedOn }, from);
    if (input.updateExpected) await tx.incomeSchedule.update({ where: { id: schedule.id }, data: { amount: input.amount } });
  });
}
