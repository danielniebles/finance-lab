import { describe, expect, it } from "vitest";
import { cardLandings, cardLandsIn, flexibleNext, periodPlan, planVerdict } from "./block-plan";
import type { BlockTotals } from "./spending-blocks";

const block = (b: BlockTotals["block"], spent: number, budget: number): BlockTotals => ({
  block: b,
  spent,
  budget,
  left: Math.max(budget - spent, 0),
  over: Math.max(spent - budget, 0),
});

describe("periodPlan", () => {
  const input = {
    income: 10_000_000,
    spent: 8_000_000,
    budget: 9_000_000,
    // Essentials 200k left, Flexible 1M left; an overspent block leaves nothing.
    blocks: [block("FIXED", 5_000_000, 5_000_000), block("ESSENTIAL", 1_800_000, 2_000_000), block("FLEXIBLE", 1_000_000, 2_000_000)],
    outside: { spent: 200_000, budget: 0 },
  };

  it("works out income left, planned saving and what's still budgeted", () => {
    const plan = periodPlan({ ...input, open: true });
    expect(plan.incomeLeft).toBe(2_000_000);
    expect(plan.planned).toBe(1_000_000);
    expect(plan.stillBudgeted).toBe(1_200_000);
    expect(plan.onTrack).toBe(800_000);
    expect(plan.short).toBe(200_000);
    expect(planVerdict(plan)).toEqual({ kind: "short", tone: "caution" });
  });

  it("counts nothing still budgeted once the period is closed", () => {
    const plan = periodPlan({ ...input, open: false });
    expect(plan.stillBudgeted).toBe(0);
    expect(plan.short).toBe(-1_000_000);
    expect(planVerdict(plan).kind).toBe("on-plan");
  });

  it("splits the income into blocks, outside spend and what's left", () => {
    const plan = periodPlan({ ...input, open: true });
    expect(plan.segments.map((s) => [s.key, s.percent])).toEqual([
      ["FIXED", 50],
      ["ESSENTIAL", 18],
      ["FLEXIBLE", 10],
      ["OUTSIDE", 2],
      ["LEFT", 20],
    ]);
  });

  it("scales to spending when it passes income, and flags it", () => {
    const plan = periodPlan({ ...input, income: 4_000_000, open: true });
    expect(plan.segments.find((s) => s.key === "LEFT")).toBeUndefined();
    expect(plan.segments.reduce((s, x) => s + x.percent, 0)).toBeCloseTo(100);
    expect(planVerdict(plan).kind).toBe("negative");
  });
});

describe("flexibleNext", () => {
  it("counts own installments only and what ends soon", () => {
    const next = flexibleNext(
      [
        { description: "RAM", amount: 300_000, forDebtor: false, slotsAfter: 0 },
        { description: "Mueble", amount: 100_000, forDebtor: false, slotsAfter: 2 },
        { description: "TV", amount: 200_000, forDebtor: false, slotsAfter: 8 },
        { description: "Arriendo Maria", amount: 1_000_000, forDebtor: true, slotsAfter: 0 },
      ],
      2_000_000,
    );
    expect(next).toMatchObject({ committed: 600_000, running: 3, free: 1_400_000, percent: 30 });
    expect(next.ending).toEqual({ names: ["RAM", "Mueble"], monthly: 400_000 });
  });
});

describe("cardLandsIn", () => {
  const today = new Date(Date.UTC(2026, 11, 17)); // Dec 17, period starts on the 25th

  it("lands in the period after the next closing's due date", () => {
    expect(cardLandsIn(today, 28, 15, 25)).toMatchObject({ month: 1, year: 2027, closed: false });
  });

  it("rolls to next month's statement once this month's has closed", () => {
    expect(cardLandsIn(today, 15, 5, 25)).toMatchObject({ month: 2, year: 2027, closed: true });
  });

  it("labels each card's closing state", () => {
    expect(cardLandings([{ name: "Nu", closingDay: 15, dueDay: 5 }, { name: "Rappi", closingDay: 17, dueDay: 2 }], today, 25)).toEqual([
      { name: "Nu", day: 15, state: "closed", month: 2 },
      { name: "Rappi", day: 17, state: "today", month: 1 },
    ]);
  });

  it("clamps the closing day to short months and counts closing day itself as open", () => {
    expect(cardLandsIn(new Date(Date.UTC(2027, 1, 28)), 31, 20, 25)).toMatchObject({ month: 3, year: 2027, closesToday: true });
  });
});
