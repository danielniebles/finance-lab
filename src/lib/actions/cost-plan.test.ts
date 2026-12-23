// @vitest-environment node
//
// A cost whose vault was archived (ADR-093): it leaves the plan, waits in To
// plan, and comes back with a vault the user picks.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => {
  const tx = {
    recurringExpense: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    vault: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
    vaultEntry: { create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
    periodicPurchaseDismissal: { deleteMany: vi.fn(), upsert: vi.fn() },
    budgetItem: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  };
  return { db: { ...tx, $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/queries/cost-plan", () => ({ getCostReview: vi.fn() }));
vi.mock("@/lib/queries/vault-envelopes", () => ({ earmarksForEntry: vi.fn() }));

import { db } from "@/lib/db";
import { getCostReview } from "@/lib/queries/cost-plan";
import { putBackCost, saveCostPlan, undoCostPlan } from "./cost-plan";
import { archiveVault } from "./vaults";

const mocked = db as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const row = { id: "madre", name: "Día de la madre", estimatedAmount: 720_000, cadenceMonths: 12, appCategoryId: "cat", inBudget: false, active: false, fundingVaultId: "old" };
const candidate = { key: "cost:madre", name: row.name, categoryId: "cat", category: "C", amount: 720_000, everyMonths: 12, nextOn: new Date("2027-06-11T12:00:00Z"), inBudget: false, monthly: 60_000, suggested: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCostReview).mockResolvedValue({ plan: { costs: [], payments: [], vaults: [], primas: [], savings: null }, toPlan: [candidate], leftOut: [], budgets: {} } as never);
  mocked.recurringExpense.update.mockResolvedValue(row);
  mocked.vault.findFirst.mockResolvedValue({ id: "gifts" });
  mocked.recurringExpense.findUniqueOrThrow.mockResolvedValue({
    ...row,
    earmarks: [{ amount: 100_000, vaultEntry: { vaultId: "old" } }],
    fundingVault: { id: "old", archivedAt: new Date(), entries: [{ amount: 100_000 }] },
  });
  mocked.vault.findUniqueOrThrow.mockResolvedValue({ id: "old", name: "Yearly costs", archivedAt: null, entries: [] });
  mocked.vaultEntry.findMany.mockResolvedValue([{ amount: 100_000, date: new Date(), createdAt: new Date(), sourceWalletId: "debit", sourceAccountId: "bank", transaction: null }]);
  mocked.vaultEntry.create.mockResolvedValueOnce({ id: "out" }).mockResolvedValueOnce({ id: "in" });
});

describe("archiveVault", () => {
  it("takes every cost it held out of the plan, by date or in a budget", async () => {
    mocked.recurringExpense.findMany.mockResolvedValue([row, { ...row, id: "fish", inBudget: true }]);
    await archiveVault("old");
    expect(mocked.recurringExpense.update.mock.calls.map((c) => c[0])).toEqual([
      { where: { id: "madre" }, data: { active: false } },
      { where: { id: "fish" }, data: { active: false } },
    ]);
  });
});

describe("planning it again", () => {
  it("turns the same cost back on in the new vault, with its money, and undo takes it out again", async () => {
    const { undo, error } = await saveCostPlan({ "cost:madre": { to: "vault:gifts" } });
    expect(error).toBeUndefined();
    expect(mocked.vaultEntry.create.mock.calls.map((c) => [c[0].data.vaultId, c[0].data.amount])).toEqual([["old", -100_000], ["gifts", 100_000]]);
    // The money still knows its wallet, on both sides.
    expect(mocked.vaultEntry.create.mock.calls.map((c) => c[0].data.sourceWalletId)).toEqual(["debit", "debit"]);
    expect(mocked.recurringExpense.update.mock.calls.at(-1)?.[0].data).toMatchObject({ active: true });
    expect(undo).toEqual([{ op: "move-cost", id: "madre", vaultId: "old", entryIds: ["out", "in"], rest: true }]);

    mocked.recurringExpense.update.mockClear();
    await undoCostPlan(undo ?? []);
    expect(mocked.recurringExpense.update.mock.calls.map((c) => c[0].data)).toEqual([{ fundingVaultId: "old", vaultPriority: null }, { active: false }]);
  });
});

describe("putBackCost", () => {
  it("only lifts the dismissal while the cost's vault is archived", async () => {
    await putBackCost("cost:madre");
    expect(mocked.periodicPurchaseDismissal.deleteMany).toHaveBeenCalledWith({ where: { key: "cost:madre" } });
    expect(mocked.recurringExpense.update).not.toHaveBeenCalled();
  });
});
