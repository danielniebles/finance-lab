import { describe, expect, it } from "vitest";
import type { VaultWithMetrics } from "@/lib/queries/vaults";
import type { RecurringExpenseRow } from "@/lib/queries/recurring";
import {
  coveragePlace,
  deadlinePlan,
  lastPaymentCopy,
  daysUntil,
  needsMoney,
  nextDueByVault,
  showsCoverage,
  sortVaultsByUrgency,
  stillNeededThisMonth,
} from "./vault-display";

function vault(o: Partial<VaultWithMetrics>): VaultWithMetrics {
  return {
    id: o.name ?? "v",
    name: "V",
    kind: "LEISURE",
    goalType: "RECURRING",
    targetAmount: null,
    targetDate: null,
    color: null,
    notes: null,
    archivedAt: null,
    createdAt: new Date(),
    entries: [],
    balance: 0,
    remaining: 0,
    monthsLeft: 0,
    requiredThisMonth: 0,
    progressPct: null,
    status: "On track",
    contributedThisMonth: 0,
    ...o,
  } as VaultWithMetrics;
}

describe("stillNeededThisMonth", () => {
  it("doesn't double-count contributions for recurring vaults", () => {
    expect(stillNeededThisMonth(vault({ requiredThisMonth: 100, contributedThisMonth: 40 }))).toBe(100);
  });
  it("nets contributions for goals", () => {
    expect(stillNeededThisMonth(vault({ goalType: "FIXED_DEADLINE", requiredThisMonth: 100, contributedThisMonth: 40 }))).toBe(60);
    expect(stillNeededThisMonth(vault({ goalType: "FIXED_DEADLINE", requiredThisMonth: 100, contributedThisMonth: 140 }))).toBe(0);
  });
});

describe("sortVaultsByUrgency", () => {
  it("orders overdue, then mandatory, then by amount; met last", () => {
    const sorted = sortVaultsByUrgency([
      vault({ name: "Met", status: "Met" }),
      vault({ name: "Gifts", status: "Underfunded", requiredThisMonth: 675_000 }),
      vault({ name: "Skin", status: "Underfunded", requiredThisMonth: 400_000 }),
      vault({ name: "Car", status: "Underfunded", kind: "MANDATORY", requiredThisMonth: 63_400 }),
      vault({ name: "Late", status: "Overdue" }),
    ]);
    expect(sorted.map((v) => v.name)).toEqual(["Late", "Car", "Gifts", "Skin", "Met"]);
  });
});

describe("nextDueByVault", () => {
  const item = (name: string, vaultId: string | null, date: string) =>
    ({ name, fundingVaultId: vaultId, nextDueDate: new Date(date) }) as RecurringExpenseRow;

  it("keeps the soonest expense per vault and skips unfunded ones", () => {
    const map = nextDueByVault([
      item("Mom's Birthday", "gifts", "2026-12-28"),
      item("Maria's Birthday", "gifts", "2026-10-10"),
      item("No vault", null, "2026-10-01"),
    ]);
    expect(map.get("gifts")?.name).toBe("Maria's Birthday");
    expect(map.size).toBe(1);
  });
});

describe("daysUntil", () => {
  it("counts calendar days", () => {
    expect(daysUntil(new Date(2026, 9, 10, 1), new Date(2026, 9, 5, 23))).toBe(5);
    expect(daysUntil(new Date(2026, 9, 5), new Date(2026, 9, 5, 18))).toBe(0);
  });
});

describe("needsMoney", () => {
  it("flags vaults behind or still missing money this month", () => {
    expect(needsMoney(vault({ status: "Underfunded" }))).toBe(true);
    expect(needsMoney(vault({ status: "Overdue" }))).toBe(true);
    expect(needsMoney(vault({ status: "On track", requiredThisMonth: 10 }))).toBe(true);
    expect(needsMoney(vault({ status: "Met" }))).toBe(false);
    expect(needsMoney(vault({ status: "Open", goalType: "OPEN_ENDED" }))).toBe(false);
  });
});

describe("deadlinePlan", () => {
  const period = { month: 10, year: 2026, startDay: 1 };
  it("spreads what's left over the months up to the deadline, this month included", () => {
    expect(deadlinePlan(1_200_000, 200_000, new Date(2027, 2, 15), period)).toEqual({ remaining: 1_000_000, months: 6, perMonth: 1_000_000 / 6 });
  });
  it("never goes negative and never divides by zero", () => {
    expect(deadlinePlan(100, 500, new Date(2026, 9, 20), period)).toEqual({ remaining: 0, months: 1, perMonth: 0 });
    expect(deadlinePlan(300, 0, new Date(2025, 0, 1), period).months).toBe(1);
  });
});

describe("showsCoverage", () => {
  const line = { id: "a", name: "A", estimatedAmount: 1, nextDueDate: new Date(), vaultPriority: null, appCategoryId: null, earmarked: 0, receivedThisMonth: 0, own: 0, covered: 0, setAside: 0, stillNeeded: 0 };
  it("only for sinking funds shared by 2+ expenses", () => {
    expect(showsCoverage(vault({ coverage: [line, { ...line, id: "b" }] }))).toBe(true);
    expect(showsCoverage(vault({ coverage: [line] }))).toBe(false);
    expect(showsCoverage(vault({ goalType: "OPEN_ENDED", coverage: [line, { ...line, id: "b" }] }))).toBe(false);
  });
});

describe("coveragePlace", () => {
  const row = (o: Partial<RecurringExpenseRow>) =>
    ({ id: "x", name: "X", estimatedAmount: 1, nextDueDate: new Date(2026, 11, 1), vaultPriority: null, fundingVaultId: "v", ...o }) as RecurringExpenseRow;
  const skin = row({ id: "skin", nextDueDate: new Date(2026, 11, 19) });
  const botox = row({ id: "botox", nextDueDate: new Date(2026, 11, 30) });
  const other = row({ id: "soat", fundingVaultId: "car" });

  it("counts only the expenses of the same vault, in coverage order", () => {
    expect(coveragePlace([skin, botox, other], botox)).toEqual({ place: 2, of: 2 });
    expect(coveragePlace([skin, { ...botox, vaultPriority: 0 }, other], { ...botox, vaultPriority: 0 })).toEqual({ place: 1, of: 2 });
  });

  it("is 0 of 0 without a vault", () => {
    expect(coveragePlace([skin], { ...skin, fundingVaultId: null })).toEqual({ place: 0, of: 0 });
  });
});

describe("lastPaymentCopy", () => {
  const paid = { id: "p1", amount: 980_000, dueDate: new Date(2026, 11, 3), paidAt: new Date(2026, 11, 3), fromVault: true };

  it("undoes a vault payment back into the envelope", () => {
    expect(lastPaymentCopy(paid, true)).toEqual({ title: "Last paid", action: "Undo payment", refund: "vault" });
  });

  it("moves no money for a payment made outside the vault", () => {
    expect(lastPaymentCopy({ ...paid, fromVault: false }, true).refund).toBe("outside");
    expect(lastPaymentCopy(paid, false).refund).toBe("outside");
  });

  it("reads a 0 payment as a skip", () => {
    expect(lastPaymentCopy({ ...paid, amount: 0, fromVault: false }, true)).toEqual({
      title: "Skipped",
      action: "Undo skip",
      refund: "none",
    });
  });
});
