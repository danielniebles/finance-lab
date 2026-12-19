// @vitest-environment node
//
// payFromVault / undoVaultPayment (ADR-085) against a small in-memory vault:
// the money that moves, what gets recorded as spending, and the way back.

import { describe, it, expect, vi, beforeEach } from "vitest";

type Earmark = { recurringExpenseId: string; amount: number };
type Entry = { id: string; vaultId: string; amount: number; date: Date; transactionId?: string; earmarks: Earmark[] };
type Expense = {
  id: string;
  name: string;
  estimatedAmount: number;
  cadenceMonths: number;
  nextDueDate: Date;
  vaultPriority: number | null;
  appCategoryId: string | null;
};
type Payment = { id: string; recurringExpenseId: string; amount: number; dueDate: Date };
type Txn = { id: string; amount: number; appCategoryId: string; walletId: string; date: Date };

const store = vi.hoisted(() => ({
  entries: [] as Entry[],
  expenses: [] as Expense[],
  payments: [] as Payment[],
  transactions: [] as Txn[],
  seq: 0,
}));

vi.mock("@/lib/db", () => {
  const nextId = (prefix: string) => `${prefix}${++store.seq}`;
  const idsIn = (where: { id: { in: string[] } }) => new Set(where.id.in);
  const tx = {
    vault: {
      findUniqueOrThrow: async () => ({
        name: "Skincare",
        fundingCategoryId: "cat-vault",
        entries: store.entries,
        recurringExpenses: store.expenses.map((e) => ({
          ...e,
          earmarks: store.entries.flatMap((v) =>
            v.earmarks
              .filter((m) => m.recurringExpenseId === e.id)
              .map((m) => ({ amount: m.amount, vaultEntry: { vaultId: v.vaultId, date: v.date } })),
          ),
        })),
      }),
    },
    wallet: { findUniqueOrThrow: async () => ({ name: "Daily", accountId: "acc1" }) },
    transaction: {
      create: async ({ data }: { data: Omit<Txn, "id"> }) => {
        const row = { ...data, id: nextId("t") };
        store.transactions.push(row);
        return row;
      },
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        store.transactions = store.transactions.filter((t) => !idsIn(where).has(t.id));
      },
    },
    vaultEntry: {
      create: async ({ data }: { data: Omit<Entry, "id" | "earmarks"> & { earmarks: { create: Earmark[] } } }) => {
        const row = { ...data, id: nextId("v"), earmarks: data.earmarks.create };
        store.entries.push(row);
        return row;
      },
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        store.entries = store.entries.filter((e) => !idsIn(where).has(e.id));
      },
    },
    recurringExpense: {
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => store.expenses.find((e) => e.id === where.id),
      update: async ({ where, data }: { where: { id: string }; data: Partial<Expense> }) => {
        store.expenses = store.expenses.map((e) => (e.id === where.id ? { ...e, ...data } : e));
      },
    },
    recurringExpensePayment: {
      create: async ({ data }: { data: Omit<Payment, "id"> }) => {
        const row = { ...data, id: nextId("p") };
        store.payments.push(row);
        return row;
      },
      findFirst: async ({ where }: { where: { recurringExpenseId: string } }) =>
        store.payments.filter((p) => p.recurringExpenseId === where.recurringExpenseId).at(-1) ?? null,
      delete: async ({ where }: { where: { id: string } }) => {
        store.payments = store.payments.filter((p) => p.id !== where.id);
      },
    },
  };
  return { db: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { payFromVault, undoVaultPayment } from "./vault-payments";

const lastNight = new Date("2026-12-18T12:00:00Z");
const due = new Date("2026-12-20T12:00:00Z");
const balance = () => store.entries.reduce((s, e) => s + e.amount, 0);
const expense = (id: string, estimatedAmount: number, appCategoryId: string | null): Expense => ({
  id,
  name: id,
  estimatedAmount,
  cadenceMonths: 3,
  nextDueDate: due,
  vaultPriority: null,
  appCategoryId,
});
const minoxidil = { expenseId: "minoxidil", label: "Minoxidil", amount: 170_000, categoryId: "cat-care" };
const botox = { expenseId: "botox", label: "Botox", amount: 990_000, categoryId: "cat-health" };

function seed(amount: number) {
  store.entries = [{ id: "v0", vaultId: "skin", amount, date: new Date("2026-11-03T12:00:00Z"), earmarks: [] }];
}

const pay = (expectedTopUp: number, walletId: string | null = "w1") =>
  payFromVault({ vaultId: "skin", payments: [minoxidil, botox], date: lastNight, walletId, expectedTopUp });

beforeEach(() => {
  store.seq = 0;
  store.payments = [];
  store.transactions = [];
  store.expenses = [expense("minoxidil", 170_000, "cat-care"), expense("botox", 990_000, "cat-health")];
  seed(900_000);
});

describe("payFromVault", () => {
  it("records only the top-up as spending, on the day of the purchase", async () => {
    await pay(260_000);
    expect(store.transactions.reduce((s, t) => s + t.amount, 0)).toBe(-260_000);
    expect(store.transactions.every((t) => t.walletId === "w1" && t.date === lastNight)).toBe(true);
    expect(balance()).toBe(0);
  });

  it("records no spending when the vault covers it, and needs no wallet", async () => {
    seed(2_000_000);
    await pay(0, null);
    expect(store.transactions).toEqual([]);
    expect(balance()).toBe(840_000);
  });

  it("pays each expense's cycle and moves its due date", async () => {
    await pay(260_000);
    expect(store.payments.map((p) => [p.recurringExpenseId, p.amount, p.dueDate])).toEqual([
      ["minoxidil", 170_000, due],
      ["botox", 990_000, due],
    ]);
    expect(store.expenses.every((e) => e.nextDueDate > due)).toBe(true);
  });

  it("writes nothing when the top-up is no longer the approved one", async () => {
    seed(500_000);
    await expect(pay(260_000)).rejects.toThrow(/balance changed/);
    expect(store.transactions).toEqual([]);
    expect(balance()).toBe(500_000);
  });

  it("rolls nothing for an item outside the vault's recurring expenses", async () => {
    const serum = { expenseId: null, label: "Serum", amount: 100_000, categoryId: null };
    await payFromVault({ vaultId: "skin", payments: [serum], date: lastNight, walletId: null, expectedTopUp: 0 });
    expect(balance()).toBe(800_000);
    expect(store.payments).toEqual([]);
  });

  it("refuses an expense the vault no longer funds", async () => {
    store.expenses = [store.expenses[0]];
    await expect(pay(260_000)).rejects.toThrow(/no longer funded/);
  });
});

describe("undoVaultPayment", () => {
  it("puts the vault, the spending and the due dates back", async () => {
    const record = await pay(260_000);
    await undoVaultPayment(record);
    expect(balance()).toBe(900_000);
    expect(store.transactions).toEqual([]);
    expect(store.payments).toEqual([]);
    expect(store.expenses.every((e) => e.nextDueDate === due)).toBe(true);
  });

  it("refuses when one of the expenses was paid again since", async () => {
    const record = await pay(260_000);
    store.payments.push({ id: "later", recurringExpenseId: "minoxidil", amount: 1, dueDate: due });
    await expect(undoVaultPayment(record)).rejects.toThrow(/Can't undo/);
    expect(balance()).toBe(0);
  });
});
