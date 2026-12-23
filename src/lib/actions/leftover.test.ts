// @vitest-environment node
//
// Moving the leftover (ADR-093): amounts are checked again on the server, and
// each cost's money lands in its own envelope.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => {
  const tx = {
    recurringExpense: { findUnique: vi.fn() },
    transaction: { create: vi.fn(), deleteMany: vi.fn() },
    vaultEntry: { create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
    appCategory: { findUniqueOrThrow: vi.fn() },
    wallet: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  };
  return { db: { ...tx, $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/queries/cost-plan", () => ({ getCostPlan: vi.fn() }));
vi.mock("@/lib/queries/safe-to-spend", () => ({ spendingWalletsNow: vi.fn() }));

import { db } from "@/lib/db";
import { addUTCDays, appToday } from "@/lib/financial-period-utils";
import { getCostPlan } from "@/lib/queries/cost-plan";
import { spendingWalletsNow } from "@/lib/queries/safe-to-spend";
import { moveLeftover, undoLeftover } from "./leftover";

const mocked = db as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const vault = { id: "gifts", name: "Gifts", archivedAt: null, fundingCategoryId: null };
const mom = { id: "mom", name: "Mom's Birthday", active: true, appCategoryId: "fam", fundingVault: vault };
const plan = {
  costs: [{ id: "mom", name: mom.name, amount: 700_000, everyMonths: 12, nextOn: addUTCDays(appToday(), 6), categoryId: "fam", vaultId: "gifts", vaultName: "Gifts", earmarked: 0, vaultPriority: null, inBudget: false }],
  payments: [],
  vaults: [{ id: "gifts", name: "Gifts", balance: 400_000 }],
  primas: [],
  savings: { id: "sav", name: "savings" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCostPlan).mockResolvedValue(plan as never);
  vi.mocked(spendingWalletsNow).mockResolvedValue({ spendingWallets: [{ id: "daily", name: "debit/daily", balance: 788_450 }] } as never);
  mocked.wallet.findUnique.mockResolvedValue({ id: "daily", name: "debit/daily", accountId: "a" });
  mocked.wallet.findUniqueOrThrow.mockResolvedValue({ id: "sav", name: "savings" });
  mocked.appCategory.findUniqueOrThrow.mockResolvedValue({ id: "cat" });
  mocked.recurringExpense.findUnique.mockResolvedValue(mom);
  mocked.transaction.create.mockResolvedValue({ id: "t1" });
  mocked.vaultEntry.create.mockResolvedValue({ id: "e1" });
});

describe("moveLeftover", () => {
  it("sets the cost's money in its envelope and transfers the rest to savings", async () => {
    const { undo, error } = await moveLeftover("daily", { costs: [{ id: "mom", amount: 300_000 }], savings: 250_000 });
    expect(error).toBeUndefined();
    expect(undo).toMatchObject({ entryIds: ["e1"], transferPairId: expect.any(String) });
    expect(mocked.vaultEntry.create.mock.calls[0][0].data).toMatchObject({ vaultId: "gifts", amount: 300_000, transactionId: "t1", earmarks: { create: [{ recurringExpenseId: "mom", amount: 300_000 }] } });
    expect(mocked.transaction.create.mock.calls.map((c) => [c[0].data.walletId, c[0].data.amount, c[0].data.isTransfer ?? false])).toEqual([
      ["daily", -300_000, false],
      ["daily", -250_000, true],
      ["sav", 250_000, true],
    ]);
  });

  it.each([
    ["more than the wallet holds", { costs: [], savings: 800_000 }, /more than the wallet/],
    ["more than the cost needs", { costs: [{ id: "mom", amount: 400_000 }], savings: 0 }, /needs less/],
    ["a cost that isn't in the plan", { costs: [{ id: "other", amount: 10_000 }], savings: 0 }, /needs less/],
    ["nothing", { costs: [], savings: 0 }, /Add an amount/],
    ["a negative amount", { costs: [{ id: "mom", amount: -5 }], savings: 100 }, /Add an amount/],
  ])("refuses %s", async (_, input, message) => {
    expect((await moveLeftover("daily", input)).error).toMatch(message);
    expect(mocked.transaction.create).not.toHaveBeenCalled();
  });

  it("only moves from a spending wallet", async () => {
    expect((await moveLeftover("sav", { costs: [], savings: 10 })).error).toMatch(/spending wallet/);
  });
});

describe("undoLeftover", () => {
  it("deletes only what a leftover move wrote", async () => {
    mocked.vaultEntry.findMany.mockResolvedValue([{ id: "e1", transactionId: "t1" }]);
    await undoLeftover({ entryIds: ["e1", "e9"], transferPairId: "pair" });
    expect(mocked.vaultEntry.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["e1"] } } });
    expect(mocked.transaction.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["t1"] } } });
    expect(mocked.transaction.deleteMany).toHaveBeenCalledWith({ where: { transferPairId: "pair", note: "Left over this month" } });
  });
});
