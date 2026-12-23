import { describe, expect, it } from "vitest";
import type { CostPlan, PlanCost } from "./cost-plan";
import { splitAmounts } from "./income-display";
import { isExtra, landingPlan, namesAndMore } from "./landing-plan";

const utc = (iso: string) => new Date(`${iso}T12:00:00Z`);
const cost = (id: string, amount: number, nextOn: string): PlanCost => ({ id, name: id, amount, everyMonths: 12, nextOn: utc(nextOn), categoryId: null, vaultId: "v", vaultName: "V", earmarked: 0, vaultPriority: null, inBudget: false });
const plan: CostPlan = {
  costs: [cost("madre", 200, "2027-06-11"), cost("tax", 300, "2027-06-25"), cost("soat", 400, "2027-08-20"), cost("next", 900, "2028-02-01")],
  payments: [],
  vaults: [{ id: "v", name: "V", balance: 0 }],
  primas: [
    { scheduleId: "p", name: "Prima", amount: 1_000, dueOn: utc("2027-06-18") },
    { scheduleId: "p", name: "Prima", amount: 1_000, dueOn: utc("2027-12-18") },
  ],
};
const payment = { percent: 0, amount: 100 };
const june = utc("2027-06-18");

describe("landingPlan", () => {
  it("pays first, then covers what's due before the next prima, and keeps the rest", () => {
    const l = landingPlan(1_500, [payment], plan, { dueOn: june, ahead: false });
    expect(l.rules).toEqual([100]);
    expect(l.costs.map((c) => [c.id, c.amount])).toEqual([["madre", 200], ["tax", 300], ["soat", 400]]);
    expect(l.rest).toBe(500);
    expect(l.until).toEqual(utc("2027-12-18"));
  });
  it("takes what's due before it as covered while it's still ahead", () => {
    expect(landingPlan(1_500, [payment], plan, { dueOn: june, ahead: true }).rest).toBe(700);
  });
  it("covers the soonest when it can't cover them all, shares last", () => {
    const l = landingPlan(700, [payment, { percent: 50 }], plan, { dueOn: june, ahead: false });
    expect(l.costs.map((c) => c.amount)).toEqual([200, 300, 100]);
    expect(l.rules).toEqual([100, 0]);
    expect(l.rest).toBe(0);
  });
  it("shows a shortfall when the payments alone don't fit", () => {
    expect(landingPlan(60, [payment], plan, { dueOn: june, ahead: false }).costs.every((c) => c.amount === 0)).toBe(true);
  });
  it("is only for extras: a salary is for the month", () => {
    expect([isExtra("SALARY"), isExtra("PRIMA"), isExtra("BONUS"), isExtra("OTHER")]).toEqual([false, true, true, true]);
  });
});

describe("a share capped by its goal", () => {
  it("never goes over what the goal lacks", () => {
    expect(splitAmounts(1_000, [{ percent: 20, cap: 50 }, { percent: 10, cap: null }])).toEqual({ amounts: [50, 100], free: 850 });
  });
});

describe("namesAndMore", () => {
  it("names a few and counts the rest", () => {
    expect(namesAndMore(["Mom", "Gilma"])).toBe("Mom and Gilma");
    expect(namesAndMore(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more");
  });
});
