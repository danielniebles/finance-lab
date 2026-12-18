import { describe, expect, it } from "vitest";
import { cardLandings, cardLandsIn, flexibleNext, planCheck, periodPlan, planVerdict } from "./block-plan";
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

  it("follows Safe to spend while the period runs (ADR-083)", () => {
    const plan = { onTrack: 261_965, short: 506_835, stillBudgeted: 879_725 };
    expect(planVerdict(plan, 400_750)).toEqual({ kind: "keep-plan", tone: "caution" });
    expect(planVerdict(plan, -10_000)).toEqual({ kind: "past-plan", tone: "danger" });
    expect(planVerdict(plan, 900_000).kind).toBe("short");
    expect(planVerdict({ onTrack: 800_000, short: 0, stillBudgeted: 100_000 }, 100_000).kind).toBe("on-plan");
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

describe("planCheck", () => {
  it("cascades from left in budget to Safe to spend, adding up exactly", () => {
    const check = planCheck({
      left: 372_890,
      flexibleLeft: 879_725,
      essentialsOver: { names: ["Supermarket", "Services"], amount: 295_892 },
      fixedOver: { names: ["Home Bills"], amount: 210_943 },
      safe: 21_973,
      groups: [
        { kind: "card", total: 378_777, names: ["Falabella", "Nu"] },
        { kind: "savings", total: 768_800, names: ["Income − budget"] },
      ],
      opening: 27_860,
    });
    expect(check.parts.map((p) => [p.key, p.amount])).toEqual([
      ["flexible", 879_725],
      ["essentials", -295_892],
      ["fixed", -210_943],
    ]);
    expect(check.steps.map((s) => [s.key, s.amount])).toEqual([
      ["card", -378_777],
      ["opening", 27_860],
    ]);
  });

  it("names what doesn't add up as other", () => {
    const none = { names: [], amount: 0 };
    const check = planCheck({ left: 100, flexibleLeft: 60, essentialsOver: none, fixedOver: none, safe: 150, groups: [], opening: 0 });
    expect(check.steps).toEqual([{ key: "other", names: [], amount: 50 }]);
    expect(check.parts.map((p) => [p.key, p.amount])).toEqual([
      ["flexible", 60],
      ["rest", 40],
    ]);
  });
});
