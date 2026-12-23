import { describe, expect, it } from "vitest";
import { incomeOf, isVaultRefund, spendOf } from "./refunds";
import { mergeParts, moneyHeld, takeMoney, vaultOrigin, type OriginEntry } from "./vault-money";

const entry = (amount: number, day: number, o: Partial<OriginEntry> = {}): OriginEntry => ({
  amount,
  date: new Date(Date.UTC(2026, 9, day)),
  createdAt: new Date(Date.UTC(2026, 9, day)),
  sourceWalletId: null,
  sourceAccountId: null,
  transaction: null,
  ...o,
});
const spent = (amount: number, day: number, walletId: string, appCategoryId: string) =>
  entry(amount, day, { sourceWalletId: walletId, sourceAccountId: "acc", transaction: { walletId, appCategoryId } });

describe("moneyHeld", () => {
  it("counts what was spent against the oldest deposits", () => {
    const held = moneyHeld([entry(100, 1), spent(200, 2, "debit", "gifts"), entry(-150, 3), spent(50, 4, "savings", "car")]);
    expect(held.map((p) => [p.kind, p.amount, p.walletId, p.categoryId])).toEqual([
      ["spent", 150, "debit", "gifts"],
      ["spent", 50, "savings", "car"],
    ]);
  });

  it("tells apart money from an expense, off a balance, and only written down", () => {
    expect(moneyHeld([entry(1, 1), entry(2, 2, { sourceWalletId: "w" }), spent(3, 3, "w", "c")]).map((p) => p.kind)).toEqual(["unsourced", "earmarked", "spent"]);
  });

  it("holds nothing in an empty vault", () => {
    expect(moneyHeld([entry(100, 1), entry(-100, 2)])).toEqual([]);
  });
});

describe("takeMoney and mergeParts", () => {
  it("takes the oldest first and adds up the same wallet", () => {
    const held = moneyHeld([spent(100, 1, "debit", "a"), spent(100, 2, "debit", "b"), spent(100, 3, "savings", "a")]);
    const taken = mergeParts(takeMoney(held, 250), (p) => p.walletId ?? "");
    expect(taken.map((p) => [p.walletId, p.amount])).toEqual([["debit", 200], ["savings", 50]]);
  });
});

describe("vaultOrigin", () => {
  it("names the latest wallet and the part that never came from one", () => {
    expect(vaultOrigin([entry(100, 1), spent(200, 2, "debit", "a"), spent(300, 3, "savings", "a")])).toEqual({ walletId: "savings", unsourced: 100 });
    expect(vaultOrigin([entry(700, 1)])).toEqual({ walletId: null, unsourced: 700 });
  });
});

describe("refunds", () => {
  const refund = { amount: 400, vaultEntry: { id: "e" } };
  it("takes a vault's refund off spending, never into income", () => {
    expect([isVaultRefund(refund), incomeOf(refund), spendOf(refund)]).toEqual([true, 0, -400]);
  });
  it("leaves income, expenses and money set aside as they were", () => {
    expect([incomeOf({ amount: 100, vaultEntry: null }), spendOf({ amount: 100 })]).toEqual([100, 0]);
    expect([incomeOf({ amount: -100, vaultEntry: { id: "e" } }), spendOf({ amount: -100, vaultEntry: { id: "e" } })]).toEqual([0, 100]);
  });
});
