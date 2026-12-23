// @vitest-environment node
//
// Payment lines (ADR-092): approving a split records them as expenses tied to
// the receipt, and undoing it deletes those expenses.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => {
  const tx = {
    transaction: { create: vi.fn(), deleteMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    vaultEntry: { create: vi.fn(), deleteMany: vi.fn() },
    recurringExpense: { findUnique: vi.fn() },
    appCategory: { findUniqueOrThrow: vi.fn() },
    wallet: { findUniqueOrThrow: vi.fn() },
    incomeReceipt: { upsert: vi.fn(), delete: vi.fn() },
    incomeAllocation: { create: vi.fn(), findMany: vi.fn() },
    incomeSchedule: { findUniqueOrThrow: vi.fn(), create: vi.fn() },
  };
  return { db: { ...tx, $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/queries/vault-envelopes", () => ({ loadVaultEnvelopes: vi.fn() }));

import { db } from "@/lib/db";
import { approveIncome, createIncomeSchedule, reopenIncome } from "./income";

const mocked = db as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const payment = { id: "r1", vaultId: null, walletId: null, percent: 0, name: "Prima mamá", amount: 650_000, appCategoryId: "fam" };
const input = {
  scheduleId: "prima",
  dueOn: "2027-06-18",
  amount: 6_975_100,
  receivedOn: "2027-06-15",
  signal: { source: "transaction" as const, id: "t0" },
  lines: [{ ruleId: "r1", amount: 700_000 }],
  updateExpected: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocked.incomeSchedule.findUniqueOrThrow.mockResolvedValue({ id: "prima", name: "Prima", wallet: { id: "w", name: "savings", accountId: "a" }, rules: [payment] });
  mocked.transaction.findUniqueOrThrow.mockResolvedValue({ id: "t0", amount: 6_975_100 });
  mocked.transaction.create.mockResolvedValue({ id: "t1" });
  mocked.incomeReceipt.upsert.mockResolvedValue({ id: "rec" });
});

describe("approveIncome with a payment line", () => {
  it("records an expense from the landing wallet, at the approved amount", async () => {
    expect(await approveIncome(input)).toEqual({});
    expect(mocked.transaction.create).toHaveBeenCalledTimes(1);
    expect(mocked.transaction.create.mock.calls[0][0].data).toMatchObject({ amount: -700_000, appCategoryId: "fam", walletId: "w", note: "Prima mamá" });
    expect(mocked.incomeAllocation.create).toHaveBeenCalledWith({ data: { receiptId: "rec", amount: 700_000, transactionId: "t1" } });
  });

  it("refuses to move more than what landed", async () => {
    expect((await approveIncome({ ...input, amount: 500_000 })).error).toMatch(/more than what landed/);
    expect(mocked.transaction.create).not.toHaveBeenCalled();
  });
});

describe("approveIncome for an extra", () => {
  it("covers known costs in their envelopes and sends the rest to savings", async () => {
    mocked.recurringExpense.findUnique.mockResolvedValue({ id: "tax", name: "Impuestos", active: true, appCategoryId: "car", fundingVault: { id: "v", archivedAt: null } });
    mocked.vaultEntry.create.mockResolvedValue({ id: "e1" });
    mocked.appCategory.findUniqueOrThrow.mockResolvedValue({ id: "cat" });
    mocked.wallet.findUniqueOrThrow.mockResolvedValue({ id: "sav", name: "savings" });
    expect(await approveIncome({ ...input, lines: [], costs: [{ id: "tax", amount: 828_000 }], savings: { walletId: "sav", amount: 1_000_000 } })).toEqual({});
    expect(mocked.vaultEntry.create.mock.calls[0][0].data.earmarks).toEqual({ create: [{ recurringExpenseId: "tax", amount: 828_000 }] });
    expect(mocked.incomeAllocation.create.mock.calls.map((c) => c[0].data.amount)).toEqual([828_000, 1_000_000]);
  });

  it("counts costs and savings against what landed", async () => {
    const res = await approveIncome({ ...input, lines: [], costs: [{ id: "tax", amount: 6_000_000 }], savings: { walletId: "sav", amount: 1_000_000 } });
    expect(res.error).toMatch(/more than what landed/);
  });
});

describe("reopenIncome", () => {
  it("deletes the payment's expense with the receipt", async () => {
    mocked.incomeAllocation.findMany.mockResolvedValue([{ vaultEntryId: null, transferPairId: null, transactionId: "t1", vaultEntry: null }]);
    await reopenIncome("rec");
    expect(mocked.transaction.deleteMany).toHaveBeenCalledWith({ where: { OR: [{ id: { in: ["t1"] } }, { transferPairId: { in: [] } }] } });
    expect(mocked.incomeReceipt.delete).toHaveBeenCalledWith({ where: { id: "rec" } });
  });
});

describe("createIncomeSchedule", () => {
  it("stores a payment as a fixed amount, not a share", async () => {
    const rules = [{ target: null, percent: 0, payment: { name: " Prima mamá ", amount: 650_000, categoryId: "fam" } }];
    expect(await createIncomeSchedule({ name: "Prima", kind: "PRIMA", amount: 6_975_100, firstDate: "2027-06-18", cadenceMonths: 6, walletId: "w", rules })).toEqual({});
    expect(mocked.incomeSchedule.create.mock.calls[0][0].data.rules.create).toEqual([{ percent: 0, sortOrder: 0, name: "Prima mamá", amount: 650_000, appCategoryId: "fam" }]);
  });
});
