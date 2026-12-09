import { describe, expect, it } from "vitest";
import {
  allocateBalance,
  fundingChunks,
  reprioritize,
  shortfallsAfterPaying,
  uncoveredSetAside,
  vaultCoverage,
  type CoverageItem,
} from "./vault-allocation";

const day = (iso: string) => new Date(`${iso}T12:00:00`);

const skin: CoverageItem & { appCategoryId: string | null } = {
  id: "skin",
  name: "Skin care",
  estimatedAmount: 375_000,
  nextDueDate: day("2026-12-19"),
  vaultPriority: null,
  appCategoryId: "care",
};
const botox: CoverageItem & { appCategoryId: string | null } = {
  id: "botox",
  name: "Botox",
  estimatedAmount: 1_650_000,
  nextDueDate: day("2026-12-30"),
  vaultPriority: null,
  appCategoryId: "care",
};

describe("allocateBalance", () => {
  it("fills the soonest due first, each up to its amount", () => {
    const out = allocateBalance(775_000, [botox, skin]);
    expect(out.map((i) => [i.id, i.covered])).toEqual([
      ["skin", 375_000],
      ["botox", 400_000],
    ]);
  });

  it("puts a manual priority ahead of due dates", () => {
    const out = allocateBalance(775_000, [skin, { ...botox, vaultPriority: 0 }]);
    expect(out.map((i) => [i.id, i.covered])).toEqual([
      ["botox", 775_000],
      ["skin", 0],
    ]);
  });

  it("covers nothing with a negative balance", () => {
    expect(allocateBalance(-10, [skin]).map((i) => i.covered)).toEqual([0]);
  });
});

describe("uncoveredSetAside", () => {
  it("spreads only the uncovered part over the months left", () => {
    // Due in March: Dec, Jan, Feb, Mar = 4 months.
    const item = { estimatedAmount: 400_000, nextDueDate: day("2027-03-10"), covered: 0 };
    expect(uncoveredSetAside(item, 12, 2026)).toBe(100_000);
    expect(uncoveredSetAside({ ...item, covered: 200_000 }, 12, 2026)).toBe(50_000);
    expect(uncoveredSetAside({ ...item, covered: 500_000 }, 12, 2026)).toBe(0);
  });
});

describe("vaultCoverage", () => {
  const soat: CoverageItem = { id: "soat", name: "SOAT", estimatedAmount: 900_000, nextDueDate: day("2027-08-20"), vaultPriority: null };
  const dec = { month: 12, year: 2026 };

  it("asks the uncovered part spread to the due date", () => {
    const out = vaultCoverage(0, 0, [soat], dec);
    expect(out.lines[0].setAside).toBe(100_000); // Dec..Aug = 9 months
    expect(out.stillNeeded).toBe(100_000);
  });

  it("keeps the ask fixed once this month's deposit is in", () => {
    const out = vaultCoverage(100_000, 100_000, [soat], dec);
    expect(out.lines[0].setAside).toBe(100_000);
    expect(out.lines[0].covered).toBe(100_000);
    expect(out.stillNeeded).toBe(0);
  });

  it("asks less when the vault already held money at the start", () => {
    expect(vaultCoverage(450_000, 0, [soat], dec).stillNeeded).toBe(50_000);
  });
});

describe("shortfallsAfterPaying", () => {
  it("is empty while the payment fits the expense's own share", () => {
    expect(shortfallsAfterPaying(775_000, [skin, botox], "botox", 400_000)).toEqual([]);
  });

  it("names the expense that ends short and by how much", () => {
    expect(shortfallsAfterPaying(775_000, [skin, botox], "botox", 700_000)).toEqual([
      { id: "skin", name: "Skin care", dueDate: skin.nextDueDate, lost: 300_000 },
    ]);
  });
});

describe("fundingChunks", () => {
  it("records money under the category of the expense it covers", () => {
    const car = { ...botox, id: "soat", name: "SOAT", appCategoryId: "vehicle" };
    expect(fundingChunks(0, 500_000, [skin, car], "fallback")).toEqual([
      { categoryId: "care", amount: 375_000 },
      { categoryId: "vehicle", amount: 125_000 },
    ]);
  });

  it("sends what no categorized expense needs to the fallback", () => {
    expect(fundingChunks(0, 500_000, [skin, { ...botox, appCategoryId: null }], "vault-cat")).toEqual([
      { categoryId: "care", amount: 375_000 },
      { categoryId: "vault-cat", amount: 125_000 },
    ]);
    expect(fundingChunks(2_025_000, 100_000, [skin, botox], null)).toEqual([{ categoryId: null, amount: 100_000 }]);
  });

  it("uses only the fallback for a vault without expenses", () => {
    expect(fundingChunks(0, 50_000, [], "goal")).toEqual([{ categoryId: "goal", amount: 50_000 }]);
  });
});

describe("reprioritize", () => {
  it("swaps with the neighbour and numbers every expense", () => {
    const out = reprioritize([skin, botox], "botox", "up");
    expect([...out.entries()]).toEqual([
      ["botox", 0],
      ["skin", 1],
    ]);
  });

  it("leaves the order alone at the edge", () => {
    expect([...reprioritize([skin, botox], "skin", "up").entries()]).toEqual([
      ["skin", 0],
      ["botox", 1],
    ]);
  });
});
