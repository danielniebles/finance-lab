"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma";
import type { CostCandidate } from "@/lib/cost-candidates";
import { budgetForCost, MoveError, type Tx } from "@/lib/cost-moves";
import { canPayFromPrima, COST_ROW, PAYMENT_ROW, paymentAsCost, VAULT_CHOICE, type PlanChoice, type PlanChoices, type PlanCost, type PlanPayment } from "@/lib/cost-plan";
import { appToday, currentFinancialMonth, getFinancialPeriodBounds, storedDay } from "@/lib/financial-period-utils";
import { PERIODIC_BUDGET_ITEM } from "@/lib/periodic-purchases";
import { getCostReview, type CostReview } from "@/lib/queries/cost-plan";
import { budgetKeptKey } from "@/lib/home-plan";
import { moveBetweenVaults } from "@/lib/vault-moves";
import { costKey, YEARLY_KEY_PREFIX } from "@/lib/yearly-costs";

/** One step back; a save returns them for its toast's Undo. */
export type PlanUndo =
  | { op: "restore-cost"; id: string }
  /** `rest`: it wasn't in the plan before, so it leaves it again. */
  | { op: "move-cost"; id: string; vaultId: string | null; entryIds: string[]; rest?: boolean }
  | { op: "delete-cost"; id: string }
  | { op: "delete-vault"; id: string }
  | { op: "archive-vault"; id: string }
  | { op: "delete-payment"; id: string }
  | { op: "add-payment"; scheduleId: string; name: string; amount: number; categoryId: string | null; sortOrder: number }
  | { op: "undismiss"; key: string }
  | { op: "budget-item"; id: string; amount: number }
  | { op: "delete-budget-item"; id: string };

type Result = { error?: string; undo?: PlanUndo[] };

function revalidate() {
  for (const path of ["/overview", "/vaults", "/income", "/expenses", "/settings/categories"]) revalidatePath(path);
}

const MOVED_NOTE = "Moved with ";
const STALE = "The plan changed. Reopen it and try again.";

async function dismiss(tx: Tx, key: string): Promise<PlanUndo> {
  await tx.periodicPurchaseDismissal.upsert({ where: { key }, create: { key }, update: {} });
  return { op: "undismiss", key };
}

// ─── Destinations ────────────────────────────────────────────────────────────

/** The vault a choice names: one of the recurring vaults, or a new one (an archived one of that name comes back). */
async function vaultFor(tx: Tx, choice: PlanChoice, categoryId: string | null, undo: PlanUndo[]): Promise<string> {
  if (choice.to !== "new") {
    const vault = await tx.vault.findFirst({ where: { id: choice.to.slice(VAULT_CHOICE.length), archivedAt: null, goalType: "RECURRING" }, select: { id: true } });
    if (!vault) throw new MoveError(STALE);
    return vault.id;
  }
  const name = choice.newVault?.trim();
  if (!name) throw new MoveError("Give the new vault a name.");
  const existing = await tx.vault.findUnique({ where: { name } });
  if (existing && existing.goalType !== "RECURRING") throw new MoveError(`There's already a vault called ${name}, for something else. Pick another name.`);
  if (existing) {
    if (existing.archivedAt) {
      await tx.vault.update({ where: { id: existing.id }, data: { archivedAt: null } });
      undo.push({ op: "archive-vault", id: existing.id });
    }
    return existing.id;
  }
  const created = await tx.vault.create({ data: { name, kind: "MANDATORY", goalType: "RECURRING", fundingCategoryId: categoryId } });
  undo.push({ op: "delete-vault", id: created.id });
  return created.id;
}

type PaymentLine = { name: string; amount: number; categoryId: string | null };

async function addPayment(tx: Tx, line: PaymentLine, prima: CostReview["plan"]["primas"][number] | undefined): Promise<PlanUndo> {
  if (!prima) throw new MoveError("Declare your prima in Income first.");
  if (!line.categoryId) throw new MoveError(`Pick a category for ${line.name} first.`);
  const lines = await tx.incomeAllocationRule.findMany({ where: { scheduleId: prima.scheduleId }, select: { amount: true, sortOrder: true } });
  const total = lines.reduce((s, l) => s + (l.amount ?? 0), line.amount);
  if (total > prima.amount) throw new MoveError(`${prima.name} doesn't cover all of these. Send some to a vault.`);
  const rule = await tx.incomeAllocationRule.create({
    data: {
      scheduleId: prima.scheduleId,
      percent: 0,
      name: line.name,
      amount: line.amount,
      appCategoryId: line.categoryId,
      sortOrder: Math.max(-1, ...lines.map((l) => l.sortOrder)) + 1,
    },
  });
  return { op: "delete-payment", id: rule.id };
}

/**
 * Moves a cost to another vault with the money saved for it: a withdrawal
 * and a deposit of the same amount, both in its envelope. No wallet changes.
 */
async function moveCost(tx: Tx, id: string, vaultId: string): Promise<string[]> {
  const cost = await tx.recurringExpense.findUniqueOrThrow({
    where: { id },
    include: {
      earmarks: { select: { amount: true, vaultEntry: { select: { vaultId: true } } } },
      fundingVault: { select: { id: true, entries: { select: { amount: true } } } },
    },
  });
  const from = cost.fundingVault;
  if (from?.id === vaultId) return [];
  const entryIds: string[] = [];
  if (from) {
    const held = cost.earmarks.filter((e) => e.vaultEntry.vaultId === from.id).reduce((s, e) => s + e.amount, 0);
    const money = Math.min(held, from.entries.reduce((s, e) => s + e.amount, 0));
    if (money > 0) {
      const earmarks = (_: string, amount: number) => [{ recurringExpenseId: id, amount }];
      entryIds.push(...(await moveBetweenVaults(tx, { from: from.id, to: vaultId, amount: money, notes: `${MOVED_NOTE}${cost.name}`, earmarks })));
    }
  }
  await tx.recurringExpense.update({ where: { id }, data: { fundingVaultId: vaultId, vaultPriority: null } });
  return entryIds;
}

async function moveCostBack(tx: Tx, step: { id: string; vaultId: string | null; entryIds: string[]; rest?: boolean }) {
  await tx.vaultEntry.deleteMany({ where: { id: { in: step.entryIds }, notes: { startsWith: MOVED_NOTE } } });
  await tx.recurringExpense.update({ where: { id: step.id }, data: { fundingVaultId: step.vaultId, vaultPriority: null } });
  if (step.rest) await deactivate(tx, step.id);
}

// ─── Saving each kind of row ─────────────────────────────────────────────────

async function deactivate(tx: Tx, id: string) {
  const cost = await tx.recurringExpense.update({ where: { id }, data: { active: false } });
  await budgetForCost(tx, cost, -1);
}

async function saveCost(tx: Tx, cost: PlanCost, choice: PlanChoice, review: CostReview, undo: PlanUndo[]) {
  if (choice.to === "skip") {
    await deactivate(tx, cost.id);
    await dismiss(tx, `${COST_ROW}${cost.id}`);
    undo.push({ op: "restore-cost", id: cost.id });
    return;
  }
  if (choice.to === "prima") {
    await deactivate(tx, cost.id);
    undo.push({ op: "restore-cost", id: cost.id }, await addPayment(tx, cost, review.plan.primas[0]));
    return;
  }
  const vaultId = await vaultFor(tx, choice, cost.categoryId, undo);
  undo.push({ op: "move-cost", id: cost.id, vaultId: cost.vaultId, entryIds: await moveCost(tx, cost.id, vaultId) });
}

async function savePayment(tx: Tx, payment: PlanPayment, choice: PlanChoice, review: CostReview, undo: PlanUndo[]) {
  if (choice.to === "prima") return;
  const rule = await tx.incomeAllocationRule.delete({ where: { id: payment.id } });
  undo.push({ op: "add-payment", scheduleId: rule.scheduleId, name: payment.name, amount: payment.amount, categoryId: payment.categoryId, sortOrder: rule.sortOrder });
  if (choice.to === "skip") {
    undo.push(await dismiss(tx, `${YEARLY_KEY_PREFIX}${costKey(payment.name)}`));
    return;
  }
  const { everyMonths, nextOn } = paymentAsCost(payment, review.plan.primas, appToday());
  const fundingVaultId = await vaultFor(tx, choice, payment.categoryId, undo);
  const created = await tx.recurringExpense.create({
    data: { name: payment.name, estimatedAmount: payment.amount, cadenceMonths: everyMonths, nextDueDate: nextOn, appCategoryId: payment.categoryId, fundingVaultId },
  });
  undo.push({ op: "delete-cost", id: created.id });
}

/**
 * A frequent purchase planned mid-month asks its vault from the next month
 * on, so planning it never takes from what's left of this one. One due
 * before then asks now.
 */
function startsOn(nextOn: Date): Date | null {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { month, year } = currentFinancialMonth(startDay);
  const next = getFinancialPeriodBounds(month, year, startDay).end;
  return nextOn < next ? null : storedDay(next);
}

/** A cost whose vault was archived goes back into the plan, with the money saved for it. */
async function replanCost(tx: Tx, c: CostCandidate, vaultId: string): Promise<PlanUndo> {
  const id = c.key.slice(COST_ROW.length);
  const before = await tx.recurringExpense.findUniqueOrThrow({ where: { id } });
  const entryIds = await moveCost(tx, id, vaultId);
  const cost = await tx.recurringExpense.update({
    where: { id },
    data: { active: true, vaultPriority: null, nextDueDate: c.nextOn, startsOn: c.inBudget ? startsOn(c.nextOn) : null },
  });
  await budgetForCost(tx, cost, 1);
  return { op: "move-cost", id, vaultId: before.fundingVaultId, entryIds, rest: true };
}

async function saveCandidate(tx: Tx, c: CostCandidate, choice: PlanChoice, review: CostReview, undo: PlanUndo[]) {
  if (choice.to === "skip") {
    undo.push(await dismiss(tx, c.key));
    return;
  }
  if (choice.to === "prima") {
    undo.push(await addPayment(tx, c, review.plan.primas[0]));
    return;
  }
  const fundingVaultId = await vaultFor(tx, choice, c.categoryId, undo);
  if (c.key.startsWith(COST_ROW)) {
    undo.push(await replanCost(tx, c, fundingVaultId));
    return;
  }
  const created = await tx.recurringExpense.create({
    data: {
      name: c.name,
      estimatedAmount: c.amount,
      cadenceMonths: c.everyMonths,
      nextDueDate: c.nextOn,
      appCategoryId: c.categoryId,
      fundingVaultId,
      inBudget: c.inBudget,
      startsOn: c.inBudget ? startsOn(c.nextOn) : null,
      notes: `Found in ${c.category}.`,
    },
  });
  await budgetForCost(tx, created, 1);
  undo.push({ op: "delete-cost", id: created.id });
}

type Row = { everyMonths: number; save: (tx: Tx, choice: PlanChoice, undo: PlanUndo[]) => Promise<void> };

function rowFor(key: string, review: CostReview): Row | null {
  const cost = review.plan.costs.find((c) => key === `${COST_ROW}${c.id}`);
  if (cost) return { everyMonths: cost.everyMonths, save: (tx, choice, undo) => saveCost(tx, cost, choice, review, undo) };
  const payment = review.plan.payments.find((p) => key === `${PAYMENT_ROW}${p.id}`);
  if (payment) return { everyMonths: 6, save: (tx, choice, undo) => savePayment(tx, payment, choice, review, undo) };
  const found = review.toPlan.find((c) => c.key === key);
  return found ? { everyMonths: found.everyMonths, save: (tx, choice, undo) => saveCandidate(tx, found, choice, review, undo) } : null;
}

function validChoice({ to }: PlanChoice, everyMonths: number): boolean {
  if (to === "prima") return canPayFromPrima(everyMonths, true);
  return to === "skip" || to === "new" || to.startsWith(VAULT_CHOICE);
}

/**
 * Saves where costs are paid from (ADR-093): found ones, planned ones and the
 * prima's payments alike. Amounts and dates are read again here, never taken
 * from the client. All or nothing.
 */
export async function saveCostPlan(choices: PlanChoices): Promise<Result> {
  const review = await getCostReview();
  const rows = Object.entries(choices).map(([key, choice]) => ({ choice, row: rowFor(key, review) }));
  if (rows.length === 0 || rows.some(({ row, choice }) => !row || !validChoice(choice, row.everyMonths))) return { error: STALE };
  const undo: PlanUndo[] = [];
  try {
    await db.$transaction(async (tx) => {
      for (const { row, choice } of rows) await row?.save(tx, choice, undo);
    });
  } catch (err) {
    if (err instanceof MoveError) return { error: err.message };
    throw err;
  }
  revalidate();
  return { undo };
}

// ─── Undo and Put back ───────────────────────────────────────────────────────

/** A cost taken out comes back as it was. When its vault is archived it waits in To plan for another one. */
async function restoreCost(tx: Tx, id: string) {
  const cost = await tx.recurringExpense.findUniqueOrThrow({ where: { id }, include: { fundingVault: { select: { archivedAt: true } } } });
  await tx.periodicPurchaseDismissal.deleteMany({ where: { key: `${COST_ROW}${id}` } });
  if (cost.active || cost.fundingVault?.archivedAt) return;
  await tx.recurringExpense.update({ where: { id }, data: { active: true } });
  await budgetForCost(tx, cost, 1);
}

/** Deletes a cost this plan created, unless money already moved for it. */
async function deleteCreatedCost(tx: Tx, id: string) {
  const cost = await tx.recurringExpense.findUnique({ where: { id }, include: { _count: { select: { payments: true, earmarks: true } } } });
  if (!cost) return;
  if (cost._count.payments + cost._count.earmarks > 0) throw new MoveError(`${cost.name} already has money or payments. Take it out from the plan instead.`);
  await tx.recurringExpense.delete({ where: { id } });
  await budgetForCost(tx, cost, -1);
}

const UNDO: { [K in PlanUndo["op"]]: (tx: Tx, step: Extract<PlanUndo, { op: K }>) => Promise<unknown> } = {
  "restore-cost": (tx, s) => restoreCost(tx, s.id),
  "move-cost": (tx, s) => moveCostBack(tx, s),
  "delete-cost": (tx, s) => deleteCreatedCost(tx, s.id),
  // Only while it's still empty.
  "delete-vault": (tx, s) => tx.vault.deleteMany({ where: { id: s.id, entries: { none: {} }, recurringExpenses: { none: {} } } }),
  "archive-vault": (tx, s) => tx.vault.updateMany({ where: { id: s.id, recurringExpenses: { none: { active: true } } }, data: { archivedAt: new Date() } }),
  "delete-payment": (tx, s) => tx.incomeAllocationRule.deleteMany({ where: { id: s.id } }),
  "add-payment": (tx, s) =>
    tx.incomeAllocationRule.create({
      data: { scheduleId: s.scheduleId, percent: 0, name: s.name, amount: s.amount, appCategoryId: s.categoryId, sortOrder: s.sortOrder },
    }),
  undismiss: (tx, s) => tx.periodicPurchaseDismissal.deleteMany({ where: { key: s.key } }),
  "budget-item": (tx, s) => tx.budgetItem.updateMany({ where: { id: s.id }, data: { amount: s.amount } }),
  "delete-budget-item": (tx, s) => tx.budgetItem.deleteMany({ where: { id: s.id } }),
};

/** Takes back a save, last step first. */
export async function undoCostPlan(steps: PlanUndo[]): Promise<Result> {
  try {
    await db.$transaction(async (tx) => {
      for (const step of [...steps].reverse()) await (UNDO[step.op] as (tx: Tx, s: PlanUndo) => Promise<unknown>)(tx, step);
    });
  } catch (err) {
    if (err instanceof MoveError) return { error: err.message };
    throw err;
  }
  revalidate();
  return {};
}

/** "Not planned" → back to the plan, or to the costs to plan. */
export async function putBackCost(key: string): Promise<Result> {
  if (key.startsWith(COST_ROW)) await db.$transaction((tx) => restoreCost(tx, key.slice(COST_ROW.length)));
  else await db.periodicPurchaseDismissal.deleteMany({ where: { key } });
  revalidate();
  return {};
}

// ─── A budget below the usual month ──────────────────────────────────────────

async function categoryBudget(tx: Prisma.TransactionClient, appCategoryId: string) {
  const items = await tx.budgetItem.findMany({ where: { appCategoryId } });
  return { items, total: items.reduce((s, i) => s + i.amount, 0) };
}

/** "Raise the budget": the category's biggest everyday item takes the difference. */
export async function raiseBudget(categoryId: string, amount: number): Promise<Result> {
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Add the new budget." };
  const res = await db.$transaction(async (tx): Promise<Result> => {
    const { items, total } = await categoryBudget(tx, categoryId);
    const item = items.filter((i) => !i.isBill && i.name !== PERIODIC_BUDGET_ITEM).sort((a, b) => b.amount - a.amount)[0];
    if (item) {
      const next = item.amount + amount - total;
      if (next < 0) return { error: "Its bills and set-asides already add up to more than that." };
      await tx.budgetItem.update({ where: { id: item.id }, data: { amount: next } });
      return { undo: [{ op: "budget-item", id: item.id, amount: item.amount }] };
    }
    if (amount <= total) return { error: "Its bills and set-asides already add up to more than that." };
    const category = await tx.appCategory.findUniqueOrThrow({ where: { id: categoryId }, select: { name: true } });
    const created = await tx.budgetItem.create({ data: { appCategoryId: categoryId, name: category.name, amount: amount - total, budgetType: "VARIABLE" } });
    return { undo: [{ op: "delete-budget-item", id: created.id }] };
  });
  if (!res.error) revalidate();
  return res;
}

/** "Keep it": Home stops asking about this budget until it changes. */
export async function keepBudget(categoryId: string): Promise<Result> {
  const undo = await db.$transaction(async (tx) => dismiss(tx, budgetKeptKey(categoryId, (await categoryBudget(tx, categoryId)).total)));
  revalidate();
  return { undo: [undo] };
}
