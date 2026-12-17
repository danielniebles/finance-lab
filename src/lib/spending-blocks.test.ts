import { describe, expect, it } from "vitest";
import { averageByCategory, essentialRows, groupByBlock, overBudgetIn, parseBlock, periodRangeLabel, splitFlexible, summarizeBlocks } from "./spending-blocks";

describe("summarizeBlocks", () => {
  it("totals each block in order and keeps unsorted categories apart", () => {
    const { blocks, unassigned } = summarizeBlocks([
      { block: "FIXED", spent: 7_751_000, budget: 7_540_000 },
      { block: "ESSENTIAL", spent: 1_690_000, budget: 1_200_000 },
      { block: "ESSENTIAL", spent: 272_000, budget: 500_000 },
      { block: "FLEXIBLE", spent: 1_970_000, budget: 2_500_000 },
      { block: null, spent: 0, budget: 350_000 },
    ]);
    expect(blocks.map((b) => b.block)).toEqual(["FIXED", "ESSENTIAL", "FLEXIBLE"]);
    expect(blocks[0]).toMatchObject({ over: 211_000, left: 0 });
    expect(blocks[1]).toMatchObject({ spent: 1_962_000, budget: 1_700_000, over: 262_000, left: 0 });
    expect(blocks[2]).toMatchObject({ left: 530_000, over: 0 });
    expect(unassigned).toEqual({ spent: 0, budget: 350_000 });
  });

  it("an empty block is all zeros", () => {
    expect(summarizeBlocks([]).blocks[1]).toEqual({ block: "ESSENTIAL", spent: 0, budget: 0, left: 0, over: 0 });
  });
});

describe("splitFlexible", () => {
  it("separates card payments from debit categories that had spending", () => {
    const split = splitFlexible(
      [
        { name: "Credit Cards", block: "FLEXIBLE", spent: 845_168 },
        { name: "Going Out", block: "FLEXIBLE", spent: 419_190 },
        { name: "Gaming", block: "FLEXIBLE", spent: 0 },
        { name: "Supermarket", block: "ESSENTIAL", spent: 1_690_000 },
      ],
      "Credit Cards",
    );
    expect(split).toEqual({ card: 845_168, debit: 419_190, debitCategories: 1 });
  });
});

describe("averageByCategory", () => {
  it("counts a period with no spend in a category as zero", () => {
    expect(averageByCategory([{ Pets: 600 }, { Pets: 900, Gas: 300 }, {}])).toEqual({ Pets: 500, Gas: 100 });
  });

  it("no periods, no averages", () => {
    expect(averageByCategory([])).toEqual({});
  });
});

describe("essentialRows", () => {
  const rows = [
    { id: "s", name: "Supermarket", block: "ESSENTIAL" as const, spent: 1_690_000, budget: 1_200_000 },
    { id: "p", name: "Pets", block: "ESSENTIAL" as const, spent: 272_000, budget: 500_000 },
    { id: "c", name: "Car", block: "ESSENTIAL" as const, spent: 0, budget: 0 },
    { id: "g", name: "Going Out", block: "FLEXIBLE" as const, spent: 419_000, budget: 400_000 },
  ];

  it("keeps Essentials with a budget, spend or history, biggest budget first", () => {
    const out = essentialRows(rows, { Supermarket: 1_354_000, Pets: 784_000 });
    expect(out.map((r) => r.name)).toEqual(["Supermarket", "Pets"]);
  });

  it("flags spend and the average running past the budget", () => {
    const [sup, pets] = essentialRows(rows, { Supermarket: 1_354_000, Pets: 784_000 });
    expect(sup).toMatchObject({ overBudget: true, averageOverBudget: true });
    expect(pets).toMatchObject({ overBudget: false, averageOverBudget: true, average: 784_000 });
  });

  it("scales each meter past its largest value so markers never sit on the edge", () => {
    const [sup] = essentialRows(rows, { Supermarket: 1_354_000 });
    expect(sup.scaleMax).toBeCloseTo(1_690_000 * 1.12);
  });

  it("a category with only history still shows", () => {
    expect(essentialRows(rows, { Car: 63_000 }).map((r) => r.name)).toContain("Car");
  });
});

describe("groupByBlock", () => {
  it("puts unsorted budgets first, unbudgeted ones last, and drops empty blocks", () => {
    const groups = groupByBlock([
      { name: "Supermarket", block: "ESSENTIAL" as const, budget: 1_200_000 },
      { name: "Income", block: null, budget: 0 },
      { name: "Education", block: null, budget: 350_000 },
      { name: "Phone Bill", block: "FIXED" as const, budget: 60_000 },
      { name: "Pets", block: "ESSENTIAL" as const, budget: 500_000 },
    ]);
    expect(groups.map((g) => g.key)).toEqual(["UNSORTED", "FIXED", "ESSENTIAL", "OUTSIDE"]);
    expect(groups[2].budget).toBe(1_700_000);
  });
});

describe("parseBlock", () => {
  it("accepts only known blocks", () => {
    expect(parseBlock("ESSENTIAL")).toBe("ESSENTIAL");
    expect(parseBlock("VARIABLE")).toBeUndefined();
    expect(parseBlock(undefined)).toBeUndefined();
  });
});

describe("periodRangeLabel", () => {
  it("names the first and last month", () => {
    expect(periodRangeLabel({ month: 9, year: 2026 }, { month: 11, year: 2026 })).toBe("Sep – Nov");
    expect(periodRangeLabel({ month: 12, year: 2025 }, { month: 2, year: 2026 })).toBe("Dec – Feb");
  });
});

describe("overBudgetIn", () => {
  it("lists the block's overspent categories, biggest first, ignoring unbudgeted ones", () => {
    const rows = [
      { name: "Services", block: "ESSENTIAL" as const, spent: 354_391, budget: 271_300 },
      { name: "Supermarket", block: "ESSENTIAL" as const, spent: 1_689_815, budget: 1_200_000 },
      { name: "Pets", block: "ESSENTIAL" as const, spent: 272_236, budget: 500_000 },
      { name: "Car", block: "ESSENTIAL" as const, spent: 160_427, budget: 0 },
      { name: "Going Out", block: "FLEXIBLE" as const, spent: 419_190, budget: 400_000 },
    ];
    expect(overBudgetIn(rows, "ESSENTIAL")).toEqual({ names: ["Supermarket", "Services"], amount: 572_906 });
  });
});
