// Moves of money already in a vault (ADR-094). Server only: each runs inside
// the caller's transaction and returns the entries it wrote, for its undo.

import { TransactionSource } from "@/generated/prisma";
import type { Tx } from "@/lib/cost-moves";
import { appTodayStored } from "@/lib/financial-period-utils";
import type { EarmarkInput } from "@/lib/queries/vault-envelopes";
import { mergeParts, moneyHeld, takeMoney, type MoneyPart } from "@/lib/vault-money";

export const ORIGIN_SELECT = {
  amount: true,
  date: true,
  createdAt: true,
  sourceWalletId: true,
  sourceAccountId: true,
  transaction: { select: { walletId: true, appCategoryId: true } },
} as const;

export async function loadMoneyHeld(tx: Tx, vaultId: string): Promise<MoneyPart[]> {
  return moneyHeld(await tx.vaultEntry.findMany({ where: { vaultId }, select: ORIGIN_SELECT }));
}

type Earmarks = (vaultId: string, amount: number) => Promise<EarmarkInput[]> | EarmarkInput[];
type VaultMove = { from: string; to: string; amount: number; notes: string; earmarks: Earmarks };

/**
 * From one vault to another: a withdrawal and a deposit per source wallet.
 * Both name that wallet, so its balance doesn't change and the money still
 * knows where it came from.
 */
export async function moveBetweenVaults(tx: Tx, move: VaultMove): Promise<string[]> {
  const taken = takeMoney(await loadMoneyHeld(tx, move.from), move.amount);
  const ids: string[] = [];
  for (const part of mergeParts(taken, (p) => p.walletId ?? "")) {
    for (const [vaultId, amount] of [[move.from, -part.amount], [move.to, part.amount]] as const) {
      const entry = await tx.vaultEntry.create({
        data: {
          vaultId,
          amount,
          date: appTodayStored(),
          notes: move.notes,
          sourceWalletId: part.walletId,
          sourceAccountId: part.accountId,
          earmarks: { create: await move.earmarks(vaultId, amount) },
        },
      });
      ids.push(entry.id);
    }
  }
  return ids;
}

export type ReturnWallet = { id: string; name: string; accountId: string };
type VaultReturn = { vault: { id: string; name: string }; wallet: ReturnWallet | null; notes: string; earmarks: Earmarks };

async function createRefund(tx: Tx, part: MoneyPart, to: ReturnWallet, vaultName: string): Promise<string> {
  const refund = await tx.transaction.create({
    data: {
      amount: part.amount,
      date: appTodayStored(),
      appCategoryId: part.categoryId,
      wallet: to.name,
      walletId: to.id,
      note: `Back from vault: ${vaultName}`,
      source: TransactionSource.MANUAL,
    },
  });
  return refund.id;
}

/**
 * Empties a vault into a wallet. Money that left as an expense comes back as
 * a refund in the same category; money only taken off a balance is put back
 * on one; money no wallet gave is released and changes none.
 */
export async function returnToWallet(tx: Tx, { vault, wallet, notes, earmarks }: VaultReturn): Promise<string[]> {
  const held = await loadMoneyHeld(tx, vault.id);
  const ids: string[] = [];
  for (const part of mergeParts(held, (p) => `${p.kind}:${p.categoryId}`)) {
    const to = part.kind === "unsourced" ? null : wallet;
    const transactionId = to && part.kind === "spent" ? await createRefund(tx, part, to, vault.name) : null;
    const entry = await tx.vaultEntry.create({
      data: {
        vaultId: vault.id,
        amount: -part.amount,
        date: appTodayStored(),
        notes,
        sourceWalletId: to?.id ?? null,
        sourceAccountId: to?.accountId ?? null,
        transactionId,
        earmarks: { create: await earmarks(vault.id, -part.amount) },
      },
    });
    ids.push(entry.id);
  }
  return ids;
}
