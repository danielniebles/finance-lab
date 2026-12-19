// @vitest-environment node
//
// resolvePayFromVault (ADR-085): what the card says, and when it asks
// instead of guessing.

import { describe, it, expect, vi, beforeEach } from "vitest";

const loadMock = vi.hoisted(() => vi.fn());
const categoryMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/queries/vault-envelopes", () => ({ loadVaultEnvelopes: loadMock }));
vi.mock("@/lib/db", () => ({
  db: {
    vault: { findMany: async () => [{ id: "skin", name: "Skincare" }, { id: "car", name: "Car" }] },
    savingsAccount: {
      findMany: async () => [
        {
          id: "a1",
          name: "Bancolombia",
          wallets: [{ id: "w1", name: "Daily" }, { id: "w2", name: "Savings" }],
        },
        { id: "a2", name: "Nu", wallets: [{ id: "w3", name: "Savings" }] },
      ],
    },
    appCategory: { findFirst: categoryMock },
    recurringExpense: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        EXPENSES.filter((e) => where.id.in.includes(e.id)).map((e) => ({ ...e, cadenceMonths: 3 })),
    },
  },
}));

import { resolvePayFromVault, type VaultPaymentParams } from "./vault-payments";

const expense = (id: string, name: string, estimatedAmount: number, earmarked: number) => ({
  id,
  name,
  estimatedAmount,
  earmarked,
  receivedThisMonth: 0,
  nextDueDate: new Date("2026-12-20T12:00:00Z"),
  vaultPriority: null,
  appCategoryId: "cat-care" as string | null,
});
const EXPENSES = [
  expense("r1", "Minoxidil", 170_000, 170_000),
  expense("r2", "Bótox", 990_000, 650_000),
  expense("r3", "Sunscreen", 100_000, 80_000),
];

const setVault = (balance: number, items = EXPENSES, fundingCategoryId: string | null = null) =>
  loadMock.mockResolvedValue({ vault: { name: "Skincare", fundingCategoryId }, balance, items });

const ITEMS = [
  { name: "minoxidil", amount: 170_000 },
  { name: "botox", amount: 990_000 },
];
const draft = (extra: Record<string, unknown> = {}) =>
  resolvePayFromVault({ vault: "skincare", items: ITEMS, date: "2026-12-18", wallet: "Daily", ...extra });
const field = (r: Awaited<ReturnType<typeof draft>>, label: string) =>
  r.fields.find((f) => f.label.includes(label))?.value;

beforeEach(() => {
  vi.clearAllMocks();
  setVault(900_000);
});

describe("resolvePayFromVault", () => {
  it("asks only for what the vault lacks and names who ends underfunded", async () => {
    const r = await draft();
    const params = r.params as VaultPaymentParams;
    expect(r.blockingMessage).toBeUndefined();
    expect(params).toMatchObject({ vaultId: "skin", date: "2026-12-18", walletId: "w1", topUp: 260_000 });
    expect(params.payments.map((p) => p.expenseId)).toEqual(["r1", "r2"]);
    expect(field(r, "Top-up")).toContain("from Daily");
    expect(field(r, "Underfunded")).toMatch(/Sunscreen .*80\.000/);
    expect(field(r, "Next cycle")).toContain("Bótox (Mar 20)");
  });

  it("needs no wallet and no warning when the vault covers it", async () => {
    setVault(2_000_000);
    const r = await draft({ wallet: undefined });
    expect(r.params).toMatchObject({ walletId: null, topUp: 0 });
    expect(field(r, "Top-up")).toBe("Not needed");
    expect(field(r, "Underfunded")).toBeUndefined();
  });

  it("asks for the wallet when there is none, it's unknown or it's ambiguous", async () => {
    expect((await draft({ wallet: undefined })).blockingMessage).toMatch(/which wallet/);
    expect((await draft({ wallet: "Debit" })).blockingMessage).toMatch(/None is called/);
    expect((await draft({ wallet: "Savings" })).blockingMessage).toMatch(/could be several/);
    expect((await draft({ wallet: "Nu Savings" })).params).toMatchObject({ walletId: "w3" });
    expect((await draft({ wallet: "Nu" })).params).toMatchObject({ walletId: "w3" });
  });

  it("never picks a wallet of an account that has several", async () => {
    const r = await draft({ wallet: "Bancolombia" });
    expect(r.blockingMessage).toMatch(/Bancolombia Daily, Bancolombia Savings/);
  });

  it("tells the model what the card says", async () => {
    expect((await draft()).modelNote).toMatch(/Top-up: .* from Daily/);
  });

  it("asks when the vault or an item could be several", async () => {
    expect((await draft({ vault: "trip" })).blockingMessage).toMatch(/Skincare, Car/);
    setVault(900_000, [expense("a", "Botox forehead", 1, 0), expense("b", "Botox jaw", 1, 0)]);
    expect((await draft()).blockingMessage).toMatch(/Botox forehead, Botox jaw/);
  });

  it("joins two purchases of the same recurring expense", async () => {
    setVault(900_000, [expense("r9", "Skincare", 1_200_000, 900_000)]);
    const r = await draft({ items: ITEMS.map((i) => ({ ...i, recurringExpenseId: "r9" })) });
    expect((r.params as VaultPaymentParams).payments).toEqual([
      { expenseId: "r9", label: "minoxidil + botox", amount: 1_160_000, categoryId: "cat-care" },
    ]);
  });

  it("says an unregistered item is only a withdrawal", async () => {
    const r = await draft({ items: [{ name: "Serum", amount: 50_000 }] });
    expect(field(r, "Payments")).toContain("not a recurring expense");
  });

  it("blocks a top-up with no category until one is given", async () => {
    setVault(0, EXPENSES.map((e) => ({ ...e, appCategoryId: null })));
    expect((await draft()).blockingMessage).toMatch(/No category/);
    categoryMock.mockResolvedValue({ id: "cat-x" });
    const r = await draft({ appCategoryName: "Health" });
    expect((r.params as VaultPaymentParams).payments.every((p) => p.categoryId === "cat-x")).toBe(true);
  });

  it("rejects a bad amount or date", async () => {
    expect((await draft({ items: [{ name: "botox", amount: -5 }] })).blockingMessage).toMatch(/How much/);
    expect((await draft({ date: "last night" })).blockingMessage).toMatch(/YYYY-MM-DD/);
  });
});
