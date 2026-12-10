// @vitest-environment node
//
// Basic behavior tests for createTransaction / deleteTransaction (Part 2 —
// the bot-primary MANUAL transaction path). Mirrors run-agent-turn.test.ts's
// module-level `vi.mock("@/lib/db", ...)` convention.

import { describe, it, expect, vi, beforeEach } from "vitest";

// resolveWalletId (ADR-036/037) queries wallet + savingsAccount on every
// createTransaction/updateTransaction call — mocked here to resolve to "no
// match" (null) by default so these tests don't need to know about wallets.
// The actual name-match/fallback/precedence logic is covered separately in
// src/lib/resolve-wallet.test.ts.
vi.mock("@/lib/db", () => ({
  db: {
    transaction: {
      create: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
    wallet: { findMany: vi.fn().mockResolvedValue([]), findUniqueOrThrow: vi.fn() },
    savingsAccount: { findMany: vi.fn().mockResolvedValue([]) },
    appCategory: { findUniqueOrThrow: vi.fn() },
    installmentPayment: { deleteMany: vi.fn() },
    incomeAllocation: { deleteMany: vi.fn() },
    vaultEntry: { delete: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { db } from "@/lib/db";
import {
  createTransaction,
  createWalletTransfer,
  deleteTransaction,
  updateTransactionCategory,
  updateTransaction,
} from "./transactions";
import { revalidatePath } from "next/cache";

const dbMock = db as unknown as {
  transaction: {
    create: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    findUniqueOrThrow: ReturnType<typeof vi.fn>;
  };
  wallet: {
    findMany: ReturnType<typeof vi.fn>;
    findUniqueOrThrow: ReturnType<typeof vi.fn>;
  };
  appCategory: { findUniqueOrThrow: ReturnType<typeof vi.fn> };
  installmentPayment: { deleteMany: ReturnType<typeof vi.fn> };
  incomeAllocation: { deleteMany: ReturnType<typeof vi.fn> };
  vaultEntry: { delete: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createTransaction", () => {
  it("creates a MANUAL row with batch/externalId/moneyLoverCategoryId null", async () => {
    dbMock.transaction.create.mockResolvedValue({ id: "txn-1" });

    await createTransaction({
      amount: -11_956,
      date: new Date(2026, 2, 10),
      appCategoryId: "cat-1",
      wallet: "Bancolombia",
      note: "Uber",
    });

    expect(dbMock.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: -11_956,
        appCategoryId: "cat-1",
        wallet: "Bancolombia",
        note: "Uber",
        source: "MANUAL",
        batchId: null,
        externalId: null,
        moneyLoverCategoryId: null,
      }),
    });
  });

  it("revalidates /expenses, /overview, and /trends", async () => {
    dbMock.transaction.create.mockResolvedValue({ id: "txn-1" });

    await createTransaction({
      amount: -1000,
      date: new Date(),
      appCategoryId: "cat-1",
      wallet: "W",
    });

    expect(revalidatePath).toHaveBeenCalledWith("/expenses");
    expect(revalidatePath).toHaveBeenCalledWith("/overview");
    expect(revalidatePath).toHaveBeenCalledWith("/trends");
  });

  it("returns the created row", async () => {
    const created = { id: "txn-1", amount: -1000 };
    dbMock.transaction.create.mockResolvedValue(created);

    const result = await createTransaction({
      amount: -1000,
      date: new Date(),
      appCategoryId: "cat-1",
      wallet: "W",
    });

    expect(result).toBe(created);
  });

  it("uses an explicitly supplied walletId as-is, bypassing name-based resolution", async () => {
    dbMock.transaction.create.mockResolvedValue({ id: "txn-1" });

    await createTransaction({
      amount: -1000,
      date: new Date(2026, 2, 10),
      appCategoryId: "cat-1",
      wallet: "Savings",
      walletId: "wallet-explicit-id",
      note: "Curated dropdown pick",
    });

    // resolveWalletId would prefetch via db.wallet.findMany/db.savingsAccount.findMany —
    // asserting those weren't called proves the name-based path was skipped entirely.
    expect(db.wallet.findMany).not.toHaveBeenCalled();
    expect(db.savingsAccount.findMany).not.toHaveBeenCalled();

    expect(dbMock.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        wallet: "Savings",
        walletId: "wallet-explicit-id",
      }),
    });
  });
});

describe("deleteTransaction", () => {
  it("deletes the transaction by id and revalidates", async () => {
    dbMock.transaction.findUnique.mockResolvedValue({ transferPairId: null });

    await deleteTransaction("txn-1");

    expect(dbMock.transaction.delete).toHaveBeenCalledWith({ where: { id: "txn-1" } });
    expect(dbMock.transaction.deleteMany).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/expenses");
    expect(revalidatePath).toHaveBeenCalledWith("/overview");
    expect(revalidatePath).toHaveBeenCalledWith("/trends");
  });

  it("deletes both legs of a wallet transfer via their shared transferPairId", async () => {
    dbMock.transaction.findUnique.mockResolvedValue({ transferPairId: "pair-1" });

    await deleteTransaction("txn-outgoing");

    expect(dbMock.transaction.deleteMany).toHaveBeenCalledWith({
      where: { transferPairId: "pair-1" },
    });
    expect(dbMock.transaction.delete).not.toHaveBeenCalled();
  });

  it("takes a vault move's entry and its split record with it (ADR-074)", async () => {
    dbMock.transaction.findUnique.mockResolvedValue({ transferPairId: null, vaultEntry: { id: "entry-1" } });
    dbMock.incomeAllocation.deleteMany.mockReturnValue("alloc-op");
    dbMock.vaultEntry.delete.mockReturnValue("entry-op");
    dbMock.transaction.delete.mockReturnValue("delete-op");

    await deleteTransaction("txn-move");

    expect(dbMock.incomeAllocation.deleteMany).toHaveBeenCalledWith({ where: { vaultEntryId: "entry-1" } });
    expect(dbMock.vaultEntry.delete).toHaveBeenCalledWith({ where: { id: "entry-1" } });
    expect(dbMock.$transaction).toHaveBeenCalledWith(["alloc-op", "entry-op", "delete-op"]);
    expect(revalidatePath).toHaveBeenCalledWith("/vaults");
  });

  it("with unmarkSlots, an own Pay all transaction takes its installment slots back to unpaid", async () => {
    dbMock.transaction.findUnique.mockResolvedValue({ transferPairId: null });
    dbMock.installmentPayment.deleteMany.mockReturnValue("unmark-op");
    dbMock.transaction.delete.mockReturnValue("delete-op");

    await deleteTransaction("txn-payall", { unmarkSlots: true });

    expect(dbMock.installmentPayment.deleteMany).toHaveBeenCalledWith({ where: { transactionId: "txn-payall" } });
    expect(dbMock.$transaction).toHaveBeenCalledWith(["unmark-op", "delete-op"]);
    expect(revalidatePath).toHaveBeenCalledWith("/installments");
  });
});

describe("createWalletTransfer", () => {
  beforeEach(() => {
    dbMock.appCategory.findUniqueOrThrow.mockImplementation(({ where }: { where: { name: string } }) =>
      Promise.resolve({ id: where.name === "Outgoing Transfer" ? "cat-out" : "cat-in", name: where.name }),
    );
    dbMock.wallet.findUniqueOrThrow.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve({ id: where.id, name: where.id === "wallet-from" ? "Nequi" : "Nu" }),
    );
    dbMock.$transaction.mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops));
    dbMock.transaction.create.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: data.amount && (data.amount as number) < 0 ? "txn-out" : "txn-in", ...data }),
    );
  });

  it("creates a negative outgoing leg and a positive incoming leg sharing a transferPairId", async () => {
    const { outgoing, incoming } = await createWalletTransfer({
      amount: 50_000,
      date: new Date(2026, 2, 10),
      fromWalletId: "wallet-from",
      toWalletId: "wallet-to",
    });

    expect(outgoing).toMatchObject({
      amount: -50_000,
      appCategoryId: "cat-out",
      walletId: "wallet-from",
      wallet: "Nequi",
      isTransfer: true,
      note: "Transfer to Nu",
    });
    expect(incoming).toMatchObject({
      amount: 50_000,
      appCategoryId: "cat-in",
      walletId: "wallet-to",
      wallet: "Nu",
      isTransfer: true,
      note: "Transfer from Nequi",
    });
    expect(outgoing.transferPairId).toBe(incoming.transferPairId);
  });

  it("rejects a transfer to the same wallet", async () => {
    await expect(
      createWalletTransfer({
        amount: 1000,
        date: new Date(),
        fromWalletId: "wallet-a",
        toWalletId: "wallet-a",
      }),
    ).rejects.toThrow("From and To wallets must be different");
  });
});

describe("updateTransactionCategory", () => {
  it("patches only appCategoryId on the given transaction", async () => {
    await updateTransactionCategory("txn-1", "cat-2");

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: { appCategoryId: "cat-2" },
    });
  });

  it("revalidates /expenses, /overview, and /trends", async () => {
    await updateTransactionCategory("txn-1", "cat-2");

    expect(revalidatePath).toHaveBeenCalledWith("/expenses");
    expect(revalidatePath).toHaveBeenCalledWith("/overview");
    expect(revalidatePath).toHaveBeenCalledWith("/trends");
  });
});

describe("updateTransaction", () => {
  it("edits a MANUAL row in place with no source flip", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MANUAL",
      appCategoryId: "cat-1",
      moneyLoverCategory: null,
    });

    await updateTransaction("txn-1", { amount: -5000, note: "Corrected" });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: { amount: -5000, note: "Corrected" },
    });
  });

  it("detaches a MONEYLOVER row: flips source, nulls batchId/moneyLoverCategoryId", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MONEYLOVER",
      appCategoryId: null,
      moneyLoverCategory: { mapping: { appCategoryId: "cat-mapped" } },
    });

    await updateTransaction("txn-1", { amount: -5000 });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: {
        amount: -5000,
        source: "MANUAL",
        batchId: null,
        moneyLoverCategoryId: null,
        appCategoryId: "cat-mapped",
      },
    });
  });

  it("prefers an explicitly supplied appCategoryId over the resolved fallback when detaching", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MONEYLOVER",
      appCategoryId: null,
      moneyLoverCategory: { mapping: { appCategoryId: "cat-mapped" } },
    });

    await updateTransaction("txn-1", { appCategoryId: "cat-explicit" });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ appCategoryId: "cat-explicit" }),
    });
  });

  it("keeps the row's existing direct appCategoryId when detaching and no new one is supplied", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MONEYLOVER",
      appCategoryId: "cat-direct",
      moneyLoverCategory: { mapping: { appCategoryId: "cat-mapped" } },
    });

    await updateTransaction("txn-1", { wallet: "Nequi" });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ appCategoryId: "cat-direct" }),
    });
  });

  it("clears the category on a MANUAL row when appCategoryId is explicitly null", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MANUAL",
      appCategoryId: "cat-1",
      moneyLoverCategory: null,
    });

    await updateTransaction("txn-1", { appCategoryId: null });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: { appCategoryId: null },
    });
  });

  it("clears the category on a detaching MONEYLOVER row when appCategoryId is explicitly null, without the fallback overriding it", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MONEYLOVER",
      appCategoryId: "cat-direct",
      moneyLoverCategory: { mapping: { appCategoryId: "cat-would-map-to" } },
    });

    await updateTransaction("txn-1", { appCategoryId: null });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ appCategoryId: null }),
    });
  });

  it("clears the note on a MANUAL row when note is explicitly null", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MANUAL",
      appCategoryId: "cat-1",
      moneyLoverCategory: null,
    });

    await updateTransaction("txn-1", { note: null });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: { note: null },
    });
  });

  it("detaches to a null appCategoryId when neither a direct category nor a mapping resolves", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MONEYLOVER",
      appCategoryId: null,
      moneyLoverCategory: null,
    });

    await updateTransaction("txn-1", { note: "Uncategorized import row" });

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ appCategoryId: null }),
    });
  });

  it("revalidates /expenses, /overview, and /trends", async () => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MANUAL",
      appCategoryId: "cat-1",
      moneyLoverCategory: null,
    });

    await updateTransaction("txn-1", { note: "x" });

    expect(revalidatePath).toHaveBeenCalledWith("/expenses");
    expect(revalidatePath).toHaveBeenCalledWith("/overview");
    expect(revalidatePath).toHaveBeenCalledWith("/trends");
  });
});

// ADR-036/037 fix: a caller-supplied walletId must still keep the legacy
// `wallet` text column in sync, so every raw reader of that column (the
// agent's read-tools.ts, LedgerItem.wallet) stays correct after an edit
// made through the Select (which only ever has the id, never the label).
// Kept as a sibling top-level describe (not nested inside "updateTransaction")
// so the outer describe's callback stays under max-lines-per-function.
describe("updateTransaction — walletId bypass keeps the legacy wallet column in sync", () => {
  beforeEach(() => {
    dbMock.transaction.findUniqueOrThrow.mockResolvedValue({
      source: "MANUAL",
      appCategoryId: "cat-1",
      moneyLoverCategory: null,
    });
  });

  it("resolves the wallet name and sets both walletId and wallet, without calling resolveWalletId()", async () => {
    dbMock.wallet.findUniqueOrThrow.mockResolvedValue({ name: "Nequi" });

    await updateTransaction("txn-1", { walletId: "wallet-2" });

    expect(dbMock.wallet.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: "wallet-2" },
      select: { name: true },
    });
    // resolveWalletId() would prefetch via db.wallet.findMany/db.savingsAccount.findMany —
    // asserting those weren't called proves name-based resolution was skipped entirely.
    expect(db.wallet.findMany).not.toHaveBeenCalled();
    expect(db.savingsAccount.findMany).not.toHaveBeenCalled();

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ walletId: "wallet-2", wallet: "Nequi" }),
    });
  });

  it("still resolves via resolveWalletId() when only the free-text wallet label is supplied", async () => {
    await updateTransaction("txn-1", { wallet: "Bancolombia" });

    expect(db.wallet.findMany).toHaveBeenCalled();
    expect(db.savingsAccount.findMany).toHaveBeenCalled();
    expect(dbMock.wallet.findUniqueOrThrow).not.toHaveBeenCalled();

    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ wallet: "Bancolombia", walletId: null }),
    });
  });

  it("prefers walletId over wallet when both are supplied in the same call", async () => {
    dbMock.wallet.findUniqueOrThrow.mockResolvedValue({ name: "Savings" });

    await updateTransaction("txn-1", { wallet: "stale label", walletId: "wallet-3" });

    expect(db.wallet.findMany).not.toHaveBeenCalled();
    expect(dbMock.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ walletId: "wallet-3", wallet: "Savings" }),
    });
  });

  it("leaves both wallet and walletId untouched when neither is supplied", async () => {
    await updateTransaction("txn-1", { note: "no wallet change" });

    expect(dbMock.wallet.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(db.wallet.findMany).not.toHaveBeenCalled();

    const call = dbMock.transaction.update.mock.calls[0][0];
    expect(call.data).not.toHaveProperty("wallet");
    expect(call.data).not.toHaveProperty("walletId");
  });
});
