import { describe, expect, it } from "vitest";
import { candidateEffect, costsToReplan, destinations, everyLabel, everyShort, mergeCandidates, soonestFirst, suggestedVault, withSuggestions } from "./cost-candidates";
import { cadencesLabel, candidatesSummary, changedChoices, choiceOptions, chosenHint, datesLabel, plannedGroups, shortList } from "./cost-plan-display";
import type { CostPlan, PlanCost } from "./cost-plan";
import type { PeriodicPurchase } from "./periodic-purchases";
import type { YearlyCost } from "./yearly-costs";

const utc = (iso: string) => new Date(`${iso}T12:00:00Z`);
const fish = { key: "market:fish", name: "Fish", categoryId: "market", category: "Supermarket", amount: 190_400, everyMonths: 4, monthly: 47_600, nextOn: utc("2027-03-10") } as PeriodicPurchase;
const yearly = (name: string, categoryId: string): YearlyCost => ({ key: `yearly:${name.toLowerCase()}`, name, categoryId, category: categoryId, amount: 600_000, everyMonths: 12, nextOn: utc("2027-02-10"), times: 2 }) as YearlyCost;
const vaults = [
  { id: "p", name: "Periodic purchases", categoryIds: ["home"] },
  { id: "car", name: "Car expenses", categoryIds: ["car"] },
];

describe("mergeCandidates", () => {
  it("lists a cost found twice once, as the frequent one", () => {
    const found = mergeCandidates([fish], [yearly("Fish", "market"), yearly("Tax", "car")], vaults);
    expect(found.map((c) => [c.name, c.inBudget])).toEqual([["Fish", true], ["Tax", false]]);
  });
  it("suggests the category's own vault, else the usual one, else a new one", () => {
    expect(suggestedVault("car", false, vaults)).toEqual({ to: "vault:car" });
    expect(suggestedVault("market", true, vaults)).toEqual({ to: "vault:p" });
    expect(suggestedVault("home", false, vaults)).toEqual({ to: "new", newVault: "Yearly costs" });
  });
});

describe("candidateEffect", () => {
  const found = mergeCandidates([fish], [yearly("Tax", "car")], vaults);
  const budgets = { market: 1_200_000, car: 0 };
  it("raises budgets only for frequent purchases", () => {
    const effect = candidateEffect(found, { "market:fish": { to: "new", newVault: " Health " }, "yearly:tax": { to: "vault:car" } }, budgets, 768_800);
    expect(effect).toMatchObject({ monthly: 47_600, savingAfter: 721_200 });
    expect(effect.budgets).toEqual([{ categoryId: "market", category: "Supermarket", before: 1_200_000, after: 1_247_600 }]);
  });
  it("changes nothing for what's left out", () => {
    expect(candidateEffect(found, { "market:fish": { to: "skip" }, "yearly:tax": { to: "skip" } }, budgets, 100)).toMatchObject({ monthly: 0, budgets: [], savingAfter: 100 });
  });
});

describe("choosing", () => {
  const found = mergeCandidates([fish], [yearly("Tax", "car"), yearly("Party", "home")], vaults);

  it("lists the soonest first", () => {
    expect(soonestFirst(found).map((c) => c.name)).toEqual(["Party", "Tax", "Fish"]);
  });
  it("fills the suggestions without touching what the user chose", () => {
    expect(withSuggestions(found, { "yearly:tax": { to: "skip" } })).toEqual({
      "yearly:tax": { to: "skip" },
      "market:fish": { to: "vault:p" },
      "yearly:party": { to: "new", newVault: "Yearly costs" },
    });
  });
  it("says where only the chosen ones go, and which vault is new", () => {
    expect(destinations(found, { "market:fish": { to: "new", newVault: " Food " }, "yearly:tax": { to: "skip" } }, vaults)).toEqual([
      { label: "Into Food (new)", names: ["Fish"] },
      { label: "Moves to Not planned", names: ["Tax"] },
    ]);
    // A new vault with the name of one that exists goes to that one.
    expect(destinations(found, { "yearly:tax": { to: "new", newVault: "Car expenses" }, "yearly:party": { to: "vault:car" } }, vaults)).toEqual([{ label: "Into Car expenses", names: ["Tax", "Party"] }]);
    expect(destinations(found, {}, vaults)).toEqual([]);
  });
  it("says what stays", () => {
    expect([chosenHint(3, 11), chosenHint(1, 2), chosenHint(2, 2)]).toEqual(["3 chosen. The other 8 stay here.", "1 chosen. The other one stays here.", "2 chosen."]);
    expect([shortList(["a", "b", "c"]), shortList(["a", "b", "c", "d"])]).toEqual(["a, b, c", "a, b and 2 more"]);
  });
});

describe("costsToReplan", () => {
  const today = utc("2026-12-23");
  const cost = (id: string, name: string, categoryId: string | null = "gifts") => ({ id, name, amount: 720_000, everyMonths: 12, nextOn: utc("2027-06-11"), categoryId, category: "C", inBudget: false });
  const replan = (rows: ReturnType<typeof cost>[], planned: string[] = [], dismissed: string[] = []) => costsToReplan(rows, planned, new Set(dismissed), vaults, today);

  it("lists what an archived vault left, choosing only a vault that already holds its category", () => {
    const found = replan([cost("1", "Día de la madre"), cost("2", "Impuestos", "car"), cost("3", "Sin categoría", null)]);
    expect(found.map((c) => [c.key, c.suggested])).toEqual([["cost:1", null], ["cost:2", { to: "vault:car" }], ["cost:3", null]]);
  });
  it("leaves out what the user took out, and what a prima or another cost already pays", () => {
    const rows = [cost("1", "Malla"), cost("2", "Prima mamá"), cost("3", "Carne")];
    expect(replan(rows, ["Prima Mama"], ["cost:1", "yearly:carne"])).toEqual([]);
  });
  it("shows the next date still ahead", () => {
    expect(replan([{ ...cost("1", "Malla"), nextOn: utc("2026-03-17") }])[0].nextOn.getUTCFullYear()).toBe(2027);
  });
});

describe("labels", () => {
  it("reads cadences and dates in words", () => {
    expect([1, 3, 6, 12].map(everyLabel)).toEqual(["every month", "every 3 months", "twice a year", "every year"]);
    expect([1, 3, 5, 6, 12].map(everyShort)).toEqual(["monthly", "4 a year", "every 5 mo", "2 a year", "yearly"]);
    expect(cadencesLabel([4, 3, 4])).toBe("every 3 or 4 months");
    expect(cadencesLabel([12, 3])).toBe("every 3 months or every year");
    expect(candidatesSummary([{ name: "Suplements", everyMonths: 3 }, { name: "Fish", everyMonths: 4 }])).toBe("Suplements and Fish, every 3 or 4 months");
    expect(datesLabel([utc("2026-12-29")])).toBe("Dec 29");
    expect(datesLabel([utc("2027-02-20"), utc("2027-05-20")])).toBe("Feb and May");
  });
  it("offers each prima only to half-yearly costs", () => {
    const values = (every: number) => choiceOptions([{ id: "v", name: "V", balance: 0 }], every, true).map((o) => o.value);
    expect(values(6)).toEqual(["vault:v", "new", "prima", "skip"]);
    expect(values(12)).toEqual(["vault:v", "new", "skip"]);
  });
});

describe("the Planned tab", () => {
  const cost = (id: string, nextOn: string, o: Partial<PlanCost> = {}): PlanCost => ({ id, name: id, amount: 100, everyMonths: 12, nextOn: utc(nextOn), categoryId: null, vaultId: "v", vaultName: "V", earmarked: 0, vaultPriority: null, inBudget: false, ...o });
  const plan: CostPlan = {
    costs: [cost("mom", "2026-12-29"), cost("tax", "2027-06-25"), cost("fish", "2027-01-10", { everyMonths: 4, inBudget: true }), cost("passport", "2030-01-01", { everyMonths: 120 }), cost("loose", "2027-01-05", { vaultId: null, vaultName: null })],
    payments: [{ id: "gilma", name: "Gilma", amount: 50, categoryId: null, found: { everyMonths: 12, nextOn: utc("2027-02-10") } }],
    vaults: [{ id: "v", name: "V", balance: 60 }],
    primas: [{ scheduleId: "p", name: "Prima", amount: 1_000, dueOn: utc("2027-06-18") }],
  };
  const groups = plannedGroups(plan, new Date("2026-12-23T00:00:00Z"));
  it("shows every planned cost once, wherever it's paid from", () => {
    expect(groups.map((g) => [g.title, g.rows.map((r) => r.name)])).toEqual([
      ["Until the June prima", ["mom", "loose"]],
      ["From the June prima", ["tax"]],
      ["Paid the day each prima lands", ["Gilma"]],
      ["Out of each salary", ["fish"]],
      ["Further ahead", ["passport"]],
    ]);
  });
  it("warns about a yearly cost each prima pays, and leaves a cost without a vault to choose", () => {
    expect(groups[2].rows[0].warning).toMatch(/once a year, around Feb 10/);
    expect(groups[0].rows[1].current).toBeNull();
  });
  it("counts only choices that differ from today's", () => {
    expect(changedChoices(plan, { "cost:mom": { to: "vault:v" }, "cost:tax": { to: "skip" }, "payment:gilma": { to: "prima" }, "cost:gone": { to: "skip" } })).toEqual({ "cost:tax": { to: "skip" } });
  });
});
