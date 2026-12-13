import { describe, expect, it } from "vitest";
import type { InstallmentRow } from "@/lib/queries/installments";
import { billingPeriodDays, computeInstallmentDue, computeRemaining, interestLeft, overdueSlots, slotInterest } from "./installment-utils";

describe("computeRemaining", () => {
  it("is 0 once every slot is paid, despite rounded monthly amounts", () => {
    // 550.450 / 3 → 183.483 per month leaves 1 peso of residue.
    expect(computeRemaining(550_450, 3, 183_483, 3)).toBe(0);
    expect(computeRemaining(950_000, 6, 158_333, 6)).toBe(0);
  });

  it("is total minus paid capital while slots remain", () => {
    expect(computeRemaining(1200, 12, 100, 4)).toBe(800);
    expect(computeRemaining(1200, 12, 100, 0)).toBe(1200);
  });
});

function inst(over: Partial<InstallmentRow>): InstallmentRow {
  return {
    id: "i1", description: "Phone", totalAmount: 1200, numInstallments: 12, monthlyAmount: 100, monthlyInterestRate: null,
    startDate: new Date(2026, 6, 10), purchaseDate: null, endDate: new Date(2027, 5, 10), notes: null, installmentsPaid: 0, remaining: 1200,
    status: "Active", payments: [], cardId: null, cardName: null, cardColor: null, cardClosingDay: null, debtorId: "d1", debtorName: "Ana",
    fundingAccountId: null, ...over,
  };
}

const paid = (n: number) => ({ id: `p${n}`, installmentNum: n, paidAt: new Date(2026, 6, 10) });

describe("overdueSlots", () => {
  it("lists unpaid slots from months before the viewed one, oldest first", () => {
    // Slots: Jul (1), Aug (2), Sep (3), Oct (4)…; slot 1 paid. Viewing Oct.
    const rows = overdueSlots(10, 2026, [inst({ payments: [paid(1)] })]);
    expect(rows.map((r) => r.installmentNum)).toEqual([2, 3]);
    expect(rows[0].overdueFrom).toEqual({ month: 8, year: 2026 });
    expect(rows.every((r) => r.payment === null && r.amount === 100)).toBe(true);
  });

  it("is empty when every earlier slot is paid or the plan starts later", () => {
    expect(overdueSlots(10, 2026, [inst({ payments: [paid(1), paid(2), paid(3)] })])).toEqual([]);
    expect(overdueSlots(10, 2026, [inst({ startDate: new Date(2026, 9, 10) })])).toEqual([]);
  });

  it("orders across installments by month", () => {
    const a = inst({ id: "a", startDate: new Date(2026, 8, 1) }); // Sep
    const b = inst({ id: "b", startDate: new Date(2025, 11, 1), numInstallments: 1 }); // Dec 2025
    expect(overdueSlots(10, 2026, [a, b]).map((r) => r.installment.id)).toEqual(["b", "a"]);
  });
});

describe("billingPeriodDays", () => {
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 17));

  it("counts the days between the two closings before the due date", () => {
    expect(billingPeriodDays(at(2026, 12, 10), 28)).toBe(31); // 28 Oct → 28 Nov
    expect(billingPeriodDays(at(2027, 1, 10), 28)).toBe(30); // 28 Nov → 28 Dec
    expect(billingPeriodDays(at(2026, 12, 5), 15)).toBe(31); // 15 Oct → 15 Nov
  });

  it("uses the same month's closing when it comes before the due day", () => {
    expect(billingPeriodDays(at(2026, 12, 20), 5)).toBe(30); // 5 Nov → 5 Dec
  });

  it("clamps a closing day past the month's end", () => {
    expect(billingPeriodDays(at(2027, 3, 10), 31)).toBe(28); // 31 Jan → 28 Feb
    expect(billingPeriodDays(at(2027, 4, 10), 28)).toBe(28); // 28 Feb → 28 Mar
  });
});

describe("computeInstallmentDue", () => {
  // Falabella, 1.710.000 in 12 at 2,089% m.v., first payment 10 Jun 2026, closing 28.
  const billing = { startDate: new Date(Date.UTC(2026, 5, 10, 17)), closingDay: 28 };

  it("charges interest by the days of the slot's billing period, as the issuer bills it", () => {
    expect(computeInstallmentDue(1_710_000, 12, 7, 2.089, billing)).toBe(160_956); // statement: 160.956,31
    expect(computeInstallmentDue(1_710_000, 12, 8, 2.089, billing)).toBe(157_384); // statement: 157.384,12
  });

  it("uses a flat 30-day month without a card calendar", () => {
    expect(computeInstallmentDue(1_710_000, 12, 7, 2.09)).toBe(160_370);
    expect(computeInstallmentDue(1_710_000, 12, 7, 2.09, { ...billing, closingDay: null })).toBe(160_370);
  });

  it("is plain capital without interest", () => {
    expect(computeInstallmentDue(1_710_000, 12, 7, null, billing)).toBe(142_500);
  });
});

describe("slotInterest / interestLeft", () => {
  // 1.200 over 12 at 1% m.v., no card calendar (30 days): slot k interest = 13 − k.
  const plan = inst({ monthlyInterestRate: 1 });

  it("is what the slot costs minus its fixed capital", () => {
    expect(slotInterest(plan, 1)).toBe(12);
    expect(slotInterest(plan, 12)).toBe(1);
    expect(slotInterest(inst({}), 1)).toBe(0);
  });

  it("adds up the interest of every slot not paid yet", () => {
    expect(interestLeft(plan)).toBe(78);
    expect(interestLeft({ ...plan, payments: [1, 2, 3, 4, 5, 6].map(paid) })).toBe(21);
    // An earlier slot left unpaid still counts.
    expect(interestLeft({ ...plan, payments: [2, 3, 4, 5, 6].map(paid) })).toBe(33);
    expect(interestLeft(inst({}))).toBe(0);
  });
});
