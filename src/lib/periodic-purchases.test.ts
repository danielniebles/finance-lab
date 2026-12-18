import { describe, expect, it } from "vitest";
import { detectPeriodicPurchases, purchaseOf, rowForBlock, setAsidePlan, type PurchaseRow } from "./periodic-purchases";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const row = (iso: string, amount: number, extra: Partial<PurchaseRow> = {}): PurchaseRow => ({
  date: d(iso),
  amount,
  categoryId: "sup",
  category: "Supermarket",
  tags: [],
  note: "Huevos",
  ...extra,
});
const today = d("2026-12-18");
const APR = "2026-04-20";

describe("purchaseOf", () => {
  it("keys by tag first, then by note, per category", () => {
    expect(purchaseOf({ categoryId: "sup", tags: ["home-clean"], note: "Éxito" })).toEqual({ key: "sup:#home-clean", name: "Home clean" });
    expect(purchaseOf({ categoryId: "sup", tags: [], note: "  Salmón " })).toEqual({ key: "sup:salmon", name: "Salmón" });
    expect(purchaseOf({ categoryId: "sup", tags: [], note: "" })).toBeNull();
  });
});

describe("detectPeriodicPurchases", () => {
  it("finds a purchase every ~3 months, merging receipts a few days apart", () => {
    const [eggs] = detectPeriodicPurchases(
      [row(APR, 230_000), row("2026-07-26", 260_000), row("2026-10-25", 100_000), row("2026-10-27", 120_000)],
      today,
    );
    expect(eggs).toMatchObject({ key: "sup:huevos", name: "Huevos", buys: 3, amount: 230_000, everyMonths: 3 });
    expect(eggs.monthly).toBe(Math.round(230_000 / 3));
  });

  it("finds a note under a generic tag, once even when a tag names the same buys", () => {
    const eggs = [APR, "2026-07-26", "2026-10-25"].map((x) => row(x, 230_000, { tags: ["groceries"] }));
    const everyday = ["2026-04-05", "2026-04-12", "2026-05-03", "2026-05-17", "2026-06-07", "2026-07-05", "2026-08-02", "2026-09-06", "2026-10-04"].map((x) =>
      row(x, 80_000, { tags: ["groceries"], note: "Éxito" }),
    );
    expect(detectPeriodicPurchases([...eggs, ...everyday], today).map((p) => p.name)).toEqual(["Huevos"]);
    const fish = [APR, "2026-07-20", "2026-10-20"].map((x) => row(x, 190_000, { tags: ["fish"], note: "Salmón" }));
    expect(detectPeriodicPurchases(fish, today).map((p) => p.key)).toEqual(["sup:#fish"]);
  });

  it("ignores top-ups when timing the purchase", () => {
    const [eggs] = detectPeriodicPurchases(
      [row(APR, 230_000), row("2026-07-26", 260_000), row("2026-08-20", 40_000), row("2026-10-25", 220_000)],
      today,
    );
    expect(eggs).toMatchObject({ buys: 3, everyMonths: 3 });
  });

  it("leaves out what a budget item already names", () => {
    const rows = ["2026-06-01", "2026-08-15", "2026-11-01"].map((x) => row(x, 124_900, { note: "Amazon Prime" }));
    expect(detectPeriodicPurchases(rows, today)).toHaveLength(1);
    expect(detectPeriodicPurchases(rows, today, new Set(["sup:amazon prime"]))).toEqual([]);
  });

  it("leaves out everyday purchases, too few buys, small ones and ones that stopped", () => {
    const monthly = ["2026-07-10", "2026-08-10", "2026-09-10", "2026-10-10"].map((x) => row(x, 50_000, { note: "Fruver" }));
    const twice = [row("2026-08-01", 200_000, { note: "Proteína" }), row("2026-10-01", 200_000, { note: "Proteína" })];
    const small = ["2026-06-01", "2026-08-01", "2026-10-01"].map((x) => row(x, 33_000, { note: "Rappi" }));
    const stopped = ["2026-01-05", "2026-03-05", "2026-05-05"].map((x) => row(x, 260_000, { note: "Comida Simona", categoryId: "pets" }));
    expect(detectPeriodicPurchases([...monthly, ...twice, ...stopped, ...small], today)).toEqual([]);
  });
});

describe("rowForBlock", () => {
  const tagged = row(APR, 220_000, { tags: ["suplements"], note: "Proteína" });
  it("keeps Essentials whole", () => {
    expect(rowForBlock("ESSENTIAL", tagged)).toEqual(tagged);
  });
  it("keeps Fixed only by tag", () => {
    expect(rowForBlock("FIXED", tagged)).toEqual({ ...tagged, note: null });
    expect(rowForBlock("FIXED", row(APR, 530_000, { tags: [], note: "Admin" }))).toBeNull();
  });
  it("skips Flexible", () => {
    expect(rowForBlock("FLEXIBLE", tagged)).toBeNull();
  });
});

describe("setAsidePlan", () => {
  it("adds each set-aside to its category's budget and takes it off the planned saving", () => {
    const [eggs] = detectPeriodicPurchases([row("2026-06-01", 210_000), row("2026-09-01", 210_000), row("2026-12-01", 210_000)], today);
    const plan = setAsidePlan([eggs, { ...eggs, key: "pets:laika", categoryId: "pets", category: "Pets", monthly: 95_000 }], new Map([["sup", 1_200_000]]), 768_800);
    expect(plan.monthly).toBe(eggs.monthly + 95_000);
    expect(plan.budgets.map((b) => [b.category, b.budget, b.adds])).toEqual([
      ["Pets", 0, 95_000],
      ["Supermarket", 1_200_000, eggs.monthly],
    ]);
    expect(plan.plannedAfter).toBe(768_800 - plan.monthly);
  });
});
