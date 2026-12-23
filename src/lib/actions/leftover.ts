"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { MoveError, setAsideForCost, transferTo } from "@/lib/cost-moves";
import { byDateBefore, costNeeds, horizons } from "@/lib/cost-plan";
import { appToday, appTodayStored } from "@/lib/financial-period-utils";
import { getCostPlan } from "@/lib/queries/cost-plan";
import { spendingWalletsNow } from "@/lib/queries/safe-to-spend";

const LABEL = "Left over this month";

export type LeftoverMoves = { costs: { id: string; amount: number }[]; savings: number };
/** What a move created, for its Undo. */
export type LeftoverUndo = { entryIds: string[]; transferPairId: string | null };
type Result = { error?: string; undo?: LeftoverUndo };

function revalidate() {
  for (const path of ["/overview", "/vaults", "/expenses", "/loans", "/income"]) revalidatePath(path);
}

function valid(amount: number): boolean {
  return Number.isFinite(amount) && amount >= 0;
}

/** Why these moves can't be made, checked against what the plan and the wallet hold now. */
function movesError(input: LeftoverMoves, needs: Map<string, number>, balance: number, hasSavings: boolean): string | null {
  const amounts = [...input.costs.map((c) => c.amount), input.savings];
  const total = amounts.reduce((s, a) => s + a, 0);
  if (!amounts.every(valid) || total <= 0) return "Add an amount to move.";
  if (total > balance) return "That's more than the wallet holds.";
  if (input.savings > 0 && !hasSavings) return "Mark a savings wallet in Settings › Wallets first.";
  // Half a peso of rounding is fine.
  if (input.costs.some((c) => c.amount > (needs.get(c.id) ?? 0) + 1)) return "One of these costs needs less than that. Send the rest to Savings.";
  return null;
}

/** Moves what's left over to the chosen costs and savings (ADR-093), all or nothing. */
export async function moveLeftover(walletId: string, input: LeftoverMoves): Promise<Result> {
  const [plan, { spendingWallets }, wallet] = await Promise.all([
    getCostPlan(),
    spendingWalletsNow(),
    db.wallet.findUnique({ where: { id: walletId }, select: { id: true, name: true, accountId: true } }),
  ]);
  const balance = spendingWallets.find((w) => w.id === walletId)?.balance;
  if (!wallet || balance === undefined) return { error: "Pick a spending wallet." };
  const dated = byDateBefore(plan, horizons(plan.primas, appToday()).next);
  const error = movesError(input, new Map(costNeeds(dated).map((n) => [n.id, n.toGo])), balance, plan.savings !== null);
  if (error) return { error };
  const how = { date: appTodayStored(), label: LABEL };
  try {
    const undo = await db.$transaction(async (tx) => {
      const entryIds: string[] = [];
      for (const c of input.costs) if (c.amount > 0) entryIds.push(await setAsideForCost(tx, c.id, c.amount, wallet, how));
      const transferPairId = input.savings > 0 && plan.savings ? await transferTo(tx, plan.savings.id, input.savings, wallet, how) : null;
      return { entryIds, transferPairId };
    });
    revalidate();
    return { undo };
  } catch (err) {
    if (err instanceof MoveError) return { error: err.message };
    throw err;
  }
}

/** Takes back a leftover move: its deposits, their expenses and its transfer. */
export async function undoLeftover(undo: LeftoverUndo): Promise<Result> {
  await db.$transaction(async (tx) => {
    // Only rows a leftover move wrote, whatever ids arrive.
    const entries = await tx.vaultEntry.findMany({
      where: { id: { in: undo.entryIds }, transaction: { note: { endsWith: `(${LABEL})` } } },
      select: { id: true, transactionId: true },
    });
    await tx.vaultEntry.deleteMany({ where: { id: { in: entries.map((e) => e.id) } } });
    await tx.transaction.deleteMany({ where: { id: { in: entries.flatMap((e) => e.transactionId ?? []) } } });
    if (undo.transferPairId) await tx.transaction.deleteMany({ where: { transferPairId: undo.transferPairId, note: LABEL } });
  });
  revalidate();
  return {};
}
