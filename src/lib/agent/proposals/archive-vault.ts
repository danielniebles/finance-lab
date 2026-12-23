// Resolver for propose_archive_vault (ADR-094): a vault with money needs a
// place for it, and that's the user's to choose.

import { db } from "@/lib/db";
import { formatCOP } from "@/lib/format";
import { ORIGIN_SELECT } from "@/lib/vault-moves";
import { moneyHeld, vaultOrigin, type ArchiveMoney } from "@/lib/vault-money";
import { blockingProposal, buildResolvedProposal, type ResolvedProposal } from "./shared";
import { NeedsAnswer, resolveVault, resolveWallet } from "./vault-payments";

type Destination = { money: ArchiveMoney; label: string };

async function destinationFor(input: Record<string, unknown>, vault: { id: string; name: string }, balance: number, unsourced: number): Promise<Destination> {
  if (input.moveToVault) {
    const target = await resolveVault(String(input.moveToVault));
    if (target.id === vault.id) throw new NeedsAnswer("The money can't stay in the vault being archived. Ask the user for another one.");
    return { money: { to: "vault", vaultId: target.id }, label: `${formatCOP(balance)} to the ${target.name} vault` };
  }
  if (unsourced >= balance) {
    return { money: { to: "wallet", walletId: null }, label: `${formatCOP(balance)} leaves the vault. No wallet gave it, so no balance changes` };
  }
  const ask = `${vault.name} still holds ${formatCOP(balance)}. If the user already said where it goes, call again with returnToWallet or moveToVault; otherwise ask whether it goes back to a wallet or to another vault.`;
  const wallet = await resolveWallet(input.returnToWallet as string | undefined, ask);
  return { money: { to: "wallet", walletId: wallet.id }, label: `${formatCOP(balance - unsourced)} back to ${wallet.name}` };
}

async function draftArchive(input: Record<string, unknown>): Promise<ResolvedProposal> {
  const vault = await resolveVault(String(input.vaultId ?? ""));
  const entries = await db.vaultEntry.findMany({ where: { vaultId: vault.id }, select: ORIGIN_SELECT });
  const balance = moneyHeld(entries).reduce((s, p) => s + p.amount, 0);
  const title = `Archive ${vault.name}`;
  if (balance <= 0) return buildResolvedProposal({ vaultId: vault.id }, title, [{ label: "Balance", value: formatCOP(0) }]);
  const { money, label } = await destinationFor(input, vault, balance, vaultOrigin(entries).unsourced);
  return buildResolvedProposal({ vaultId: vault.id, money }, title, [{ label: "Its money", value: label }]);
}

export async function resolveArchiveVault(input: Record<string, unknown>): Promise<ResolvedProposal> {
  try {
    return await draftArchive(input);
  } catch (err) {
    if (err instanceof NeedsAnswer) return blockingProposal("Archive vault", err.message, input);
    throw err;
  }
}
