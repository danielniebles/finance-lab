// @vitest-environment node
//
// undoRecurringPayment: takes back only the latest Pay / Skip, with its vault
// withdrawal, and puts the due date back.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => {
  const tx = {
    recurringExpensePayment: { findFirst: vi.fn(), delete: vi.fn() },
    vaultEntry: { deleteMany: vi.fn() },
    recurringExpense: { update: vi.fn() },
  };
  return { db: { ...tx, $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { db } from "@/lib/db";
import { undoRecurringPayment } from "./recurring";

const dbMock = db as unknown as {
  recurringExpensePayment: { findFirst: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  vaultEntry: { deleteMany: ReturnType<typeof vi.fn> };
  recurringExpense: { update: ReturnType<typeof vi.fn> };
};

const due = new Date(2026, 11, 3);

describe("undoRecurringPayment", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes the payment and its withdrawal, and puts the due date back", async () => {
    dbMock.recurringExpensePayment.findFirst.mockResolvedValue({ id: "p2", dueDate: due, vaultEntryId: "ve1" });
    await undoRecurringPayment("r1", "p2");
    expect(dbMock.recurringExpensePayment.findFirst).toHaveBeenCalledWith({
      where: { recurringExpenseId: "r1" },
      orderBy: { paidAt: "desc" },
    });
    expect(dbMock.recurringExpensePayment.delete).toHaveBeenCalledWith({ where: { id: "p2" } });
    expect(dbMock.vaultEntry.deleteMany).toHaveBeenCalledWith({ where: { id: "ve1" } });
    expect(dbMock.recurringExpense.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { nextDueDate: due } });
  });

  it("only moves the date for a skip or a payment outside the vault", async () => {
    dbMock.recurringExpensePayment.findFirst.mockResolvedValue({ id: "p2", dueDate: due, vaultEntryId: null });
    await undoRecurringPayment("r1", "p2");
    expect(dbMock.vaultEntry.deleteMany).not.toHaveBeenCalled();
    expect(dbMock.recurringExpense.update).toHaveBeenCalled();
  });

  it("refuses when the payment is no longer the latest", async () => {
    dbMock.recurringExpensePayment.findFirst.mockResolvedValue({ id: "p3", dueDate: due, vaultEntryId: null });
    await expect(undoRecurringPayment("r1", "p2")).rejects.toThrow(/latest payment/);
    expect(dbMock.recurringExpensePayment.delete).not.toHaveBeenCalled();
    expect(dbMock.recurringExpense.update).not.toHaveBeenCalled();
  });
});
