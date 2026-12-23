// @vitest-environment node
//
// Archiving a vault that still holds money (ADR-094): it goes back to a
// wallet or to another vault first, and Undo brings everything back.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => {
  const tx = {
    recurringExpense: { findMany: vi.fn(), update: vi.fn() },
    vault: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
    vaultEntry: { create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn(), aggregate: vi.fn() },
    transaction: { create: vi.fn(), deleteMany: vi.fn() },
    wallet: { findUnique: vi.fn() },
    budgetItem: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  };
  return { db: { ...tx, $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/queries/vault-envelopes", () => ({ earmarksForEntry: vi.fn().mockResolvedValue([]) }));

import { db } from "@/lib/db";
import { archiveVault, undoArchiveVault } from "./vaults";

const mocked = db as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const day = (d: number) => new Date(Date.UTC(2026, 9, d));
const written = { amount: 100, date: day(1), createdAt: day(1), sourceWalletId: null, sourceAccountId: null, transaction: null };
const setAside = { amount: 400, date: day(2), createdAt: day(2), sourceWalletId: "debit", sourceAccountId: "bank", transaction: { walletId: "debit", appCategoryId: "gifts" } };

function holding(...entries: (typeof written | typeof setAside)[]) {
  mocked.vault.findUniqueOrThrow.mockResolvedValue({ id: "v", name: "Gifts", archivedAt: null, entries });
  mocked.vaultEntry.findMany.mockResolvedValue(entries);
}
const created = () => mocked.vaultEntry.create.mock.calls.map((c) => c[0].data);

beforeEach(() => {
  vi.clearAllMocks();
  let n = 0;
  mocked.vaultEntry.create.mockImplementation(async () => ({ id: `e${++n}` }));
  mocked.transaction.create.mockResolvedValue({ id: "refund" });
  mocked.recurringExpense.findMany.mockResolvedValue([]);
  mocked.wallet.findUnique.mockResolvedValue({ id: "savings", name: "Savings", accountId: "bank2" });
  mocked.vault.findFirst.mockResolvedValue({ id: "other" });
});

describe("archiveVault with money", () => {
  it("won't hide money: it asks where it goes", async () => {
    holding(setAside);
    expect((await archiveVault("v")).error).toMatch(/still has money/);
    expect(mocked.vault.update).not.toHaveBeenCalled();
  });

  it("gives it back to the wallet as a refund in its category, and releases what no wallet gave", async () => {
    holding(written, setAside);
    const { undo, error } = await archiveVault("v", { to: "wallet", walletId: "savings" });
    expect(error).toBeUndefined();
    expect(mocked.transaction.create).toHaveBeenCalledTimes(1);
    expect(mocked.transaction.create.mock.calls[0][0].data).toMatchObject({ amount: 400, walletId: "savings", appCategoryId: "gifts" });
    expect(created()).toMatchObject([
      { vaultId: "v", amount: -100, sourceWalletId: null, transactionId: null },
      { vaultId: "v", amount: -400, sourceWalletId: "savings", transactionId: "refund" },
    ]);
    expect(undo).toEqual({ vaultId: "v", costIds: [], entryIds: ["e1", "e2"] });
  });

  it("needs a wallet when one gave the money, and none when it was only written down", async () => {
    holding(setAside);
    expect((await archiveVault("v", { to: "wallet", walletId: null })).error).toMatch(/Choose the wallet/);
    holding(written);
    expect((await archiveVault("v", { to: "wallet", walletId: null })).error).toBeUndefined();
    expect(mocked.transaction.create).not.toHaveBeenCalled();
  });

  it("moves it to another vault naming the same wallet on both sides, so no balance changes", async () => {
    holding(setAside);
    await archiveVault("v", { to: "vault", vaultId: "other" });
    expect(created().map((e) => [e.vaultId, e.amount, e.sourceWalletId])).toEqual([["v", -400, "debit"], ["other", 400, "debit"]]);
    expect(mocked.transaction.create).not.toHaveBeenCalled();
  });
});

describe("undoArchiveVault", () => {
  const step = { vaultId: "v", costIds: ["c"], entryIds: ["e1", "e2"] };

  it("deletes the moves and their refund, and brings back the vault and its costs", async () => {
    mocked.vaultEntry.findMany.mockResolvedValue([{ id: "e1", vaultId: "v", transactionId: null }, { id: "e2", vaultId: "v", transactionId: "refund" }]);
    mocked.recurringExpense.findMany.mockResolvedValue([{ id: "c", inBudget: false }]);
    expect(await undoArchiveVault(step)).toEqual({});
    expect(mocked.transaction.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["refund"] } } });
    expect(mocked.vault.update).toHaveBeenCalledWith({ where: { id: "v" }, data: { archivedAt: null } });
    expect(mocked.recurringExpense.update).toHaveBeenCalledWith({ where: { id: "c" }, data: { active: true } });
  });

  it("stops when the other vault already spent it", async () => {
    mocked.vaultEntry.findMany.mockResolvedValue([{ id: "e1", vaultId: "v", transactionId: null }, { id: "e2", vaultId: "other", transactionId: null }]);
    mocked.vaultEntry.aggregate.mockResolvedValue({ _sum: { amount: -50 } });
    expect((await undoArchiveVault(step)).error).toMatch(/already spent/);
    expect(mocked.vault.update).not.toHaveBeenCalled();
  });
});
