import { describe, expect, it } from "vitest";
import {
  applyChoices,
  byDateBefore,
  canPayFromPrima,
  costLines,
  costNeeds,
  datedCosts,
  horizons,
  nextPrimaAfter,
  pace,
  planGroups,
  primaOutcome,
  shareByDate,
  totals,
  twinOf,
  usualCapacity,
  type CostPlan,
  type PlanCost,
} from "./cost-plan";

const utc = (iso: string) => new Date(`${iso}T12:00:00Z`);
const today = new Date("2026-12-22T00:00:00Z");
const cost = (id: string, amount: number, nextOn: string, vaultId: string | null, o: Partial<PlanCost> = {}): PlanCost => ({
  id,
  name: id,
  amount,
  everyMonths: 12,
  nextOn: utc(nextOn),
  categoryId: "c",
  vaultId,
  vaultName: vaultId,
  earmarked: 0,
  vaultPriority: null,
  inBudget: false,
  ...o,
});
const prima = (dueOn: string) => ({ scheduleId: "p", name: "Prima", amount: 6_975_100, dueOn: utc(dueOn) });
const pay = (id: string, amount: number) => ({ id, name: id, amount, categoryId: "c", found: null });

/** The plan drawn on the mockup canvas. */
const plan: CostPlan = {
  costs: [
    cost("mom", 700_000, "2026-12-29", "gifts"),
    cost("gilma", 600_000, "2027-02-10", "yearly"),
    cost("skin", 250_000, "2027-02-20", "skin", { everyMonths: 3 }),
    cost("malla", 190_000, "2027-03-17", "yearly"),
    cost("tecno", 350_000, "2027-03-25", "car", { earmarked: 82_938 }),
    cost("madre", 720_000, "2027-06-11", "yearly"),
    cost("impuestos", 828_000, "2027-06-25", "car"),
    cost("botox", 1_100_000, "2027-06-30", "skin", { everyMonths: 6 }),
    cost("declaracion", 270_000, "2027-08-09", "yearly"),
    cost("soat", 697_400, "2027-08-20", "car", { earmarked: 77_489 }),
    cost("maria", 500_000, "2027-10-11", "gifts"),
  ],
  payments: [pay("mamá", 650_000), pay("prima gilma", 205_000)],
  vaults: [
    { id: "gifts", name: "Gifts", balance: 400_000 },
    { id: "car", name: "Car expenses", balance: 160_427 },
    { id: "skin", name: "Skin Care", balance: 0 },
    { id: "yearly", name: "Yearly costs", balance: 0 },
  ],
  primas: [prima("2027-06-18"), prima("2027-12-18")],
};

describe("datedCosts", () => {
  it("groups the costs around the next prima, repeats included", () => {
    const { now, later } = planGroups(plan, today);
    expect(totals(now)).toEqual({ total: 3_060_000, saved: 482_938, missing: 2_577_062 });
    expect(totals(later)).toEqual({ total: 3_895_400, saved: 77_489, missing: 3_817_911 });
    expect(costLines(now).find((l) => l.cost.id === "skin")).toMatchObject({ total: 500_000, dates: [utc("2027-02-20"), utc("2027-05-20")] });
  });

  it("keeps an envelope for its own cost, later times too", () => {
    const skin = cost("skin", 100, "2027-02-01", "v", { everyMonths: 1, earmarked: 150 });
    const other = cost("other", 100, "2027-01-01", "v");
    const dated = datedCosts({ costs: [skin, other], vaults: [{ id: "v", name: "V", balance: 170 }] }, utc("2027-04-01"));
    expect(dated.map((d) => [d.cost.id, d.covered])).toEqual([
      ["other", 20],
      ["skin", 100],
      ["skin", 50],
    ]);
  });

  it("never counts more than the vault holds: the last due gives way", () => {
    const costs = [cost("a", 100, "2027-01-01", "v", { earmarked: 80 }), cost("b", 100, "2027-02-01", "v", { earmarked: 80 })];
    const dated = datedCosts({ costs, vaults: [{ id: "v", name: "V", balance: 100 }] }, utc("2027-03-01"));
    expect(dated.map((d) => d.covered)).toEqual([80, 20]);
  });
});

describe("shareByDate", () => {
  const { now } = planGroups(plan, today);
  it("covers what's due first, then the next", () => {
    const { byCost, rest } = shareByDate(500_000, now);
    expect([...byCost]).toEqual([
      ["mom", 300_000],
      ["gilma", 200_000],
    ]);
    expect(rest).toBe(0);
  });
  it("leaves the rest for savings once everything is covered", () => {
    expect(shareByDate(3_000_000, now).rest).toBe(422_938);
    expect(shareByDate(600_000, []).rest).toBe(600_000);
  });
  it("skips monthly-budget costs and costs without a vault", () => {
    const odd = { ...plan, costs: [cost("fish", 190_000, "2027-01-05", "skin", { inBudget: true }), cost("loose", 90_000, "2027-01-06", null)] };
    expect(shareByDate(100_000, byDateBefore(odd, utc("2027-06-18"))).rest).toBe(100_000);
  });
  it("lists each short cost once, soonest first", () => {
    expect(costNeeds(now).map((n) => [n.id, n.toGo])).toEqual([
      ["mom", 300_000],
      ["gilma", 600_000],
      ["skin", 500_000],
      ["malla", 190_000],
      ["tecno", 267_062],
      ["madre", 720_000],
    ]);
  });
});

describe("pace", () => {
  const { now, horizons: h } = planGroups(plan, today);
  const paydays = ["2026-12-25", "2027-01-25", "2027-02-25", "2027-03-25", "2027-04-25", "2027-05-25"].map((d) => new Date(`${d}T00:00:00Z`));
  it("is on track while each date fits in the month ends before it", () => {
    const p = pace(now, paydays, h.next, 770_000);
    expect(Math.round(p.monthly)).toBe(429_510);
    expect(p.onTrack).toBe(true);
  });
  it("names the first cost that no longer fits", () => {
    expect(pace(now, paydays, h.next, 200_000).firstShort?.cost.id).toBe("mom");
    expect(pace(now, paydays, h.next, 310_000).firstShort?.cost.id).toBe("gilma");
  });
  it("doesn't warn without history, or when nothing is due", () => {
    expect(pace(now, paydays, h.next, null).onTrack).toBe(true);
    expect(pace([], paydays, h.next, -5).onTrack).toBe(true);
  });
  it("measures a usual month by the median income", () => {
    expect(usualCapacity([13_000, 20_000, 12_000], 12_500)).toBe(500);
    expect(usualCapacity([13_000, 20_000], 12_500)).toBeNull();
  });
});

describe("editing the plan", () => {
  it("shows what the next prima would set aside and leave", () => {
    expect(primaOutcome(plan, today)).toMatchObject({ setAside: 3_817_911, stays: 2_302_189 });
    expect(primaOutcome({ ...plan, primas: [] }, today)).toBeNull();
  });
  it("takes a cost out", () => {
    const out = applyChoices(plan, { "cost:declaracion": { to: "skip" } }, today);
    expect(primaOutcome(out, today)?.setAside).toBe(3_547_911);
  });
  it("moves a cost with its envelope", () => {
    const moved = applyChoices(plan, { "cost:tecno": { to: "vault:gifts" } }, today);
    expect(moved.vaults.map((v) => v.balance)).toEqual([482_938, 77_489, 0, 0]);
    expect(totals(planGroups(moved, today).now).missing).toBe(2_577_062);
  });
  it("sets a yearly payment aside once instead of from each prima", () => {
    const line = { ...pay("gilma", 600_000), found: { everyMonths: 12, nextOn: utc("2027-02-10") } };
    const twice = { ...plan, costs: plan.costs.filter((c) => c.id !== "gilma"), payments: [...plan.payments, line] };
    expect(primaOutcome(twice, today)?.stays).toBe(1_702_189);
    const once = applyChoices(twice, { "payment:gilma": { to: "new", newVault: "Family" } }, today);
    expect(primaOutcome(once, today)?.stays).toBe(2_302_189);
    expect(once.vaults.at(-1)).toMatchObject({ name: "Family", balance: 0 });
  });
  it("offers the prima only to costs that come back with it", () => {
    expect([canPayFromPrima(6, true), canPayFromPrima(12, true), canPayFromPrima(6, false)]).toEqual([true, false, false]);
  });
  it("points at a cost planned twice, on the smaller one", () => {
    const twin = cost("cumple", 200_000, "2027-10-11", "yearly");
    const all = [...plan.costs, twin];
    expect(twinOf(twin, all)?.id).toBe("maria");
    expect(twinOf(plan.costs[10], all)).toBeNull();
  });
});

describe("horizons", () => {
  it("falls back to half years without a prima", () => {
    expect(horizons([], today)).toEqual({ next: utc("2027-06-22"), after: utc("2027-12-22"), hasPrima: false });
  });
  it("reaches the prima after the one landing", () => {
    expect(nextPrimaAfter(plan.primas, utc("2027-06-18"))).toEqual(utc("2027-12-18"));
    expect(nextPrimaAfter(plan.primas, utc("2027-12-18"))).toEqual(utc("2028-06-18"));
  });
});
