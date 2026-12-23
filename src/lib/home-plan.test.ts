import { describe, expect, it } from "vitest";
import type { DatedCost } from "./cost-plan";
import { biggestBudgetGap, budgetKeptKey, comingUp, homeTodos, vaultsFundedSoon, type HomeTodoInput } from "./home-plan";
import type { IncomeOccurrence } from "./income-display";
import type { IncomePlan } from "./queries/income";

const utc = (iso: string) => new Date(`${iso}T12:00:00Z`);

function schedule(o: object) {
  return { id: "sal", name: "Salario", kind: "SALARY", amount: 6_000_000, firstDate: utc("2026-12-10"), cadenceMonths: 1, endedOn: null, walletId: "w", walletName: "debit/daily", rules: [], ...o };
}
const carRule = { id: "r", percent: 2, vaultId: "car", walletId: null, kind: "vault" };
const plan = (o: object = {}) =>
  ({
    schedules: [schedule({}), schedule({ id: "prima", kind: "PRIMA", cadenceMonths: 6, rules: [carRule] })],
    occurrences: [
      { scheduleId: "prima", status: "received", dueOn: utc("2026-12-18") },
      { scheduleId: "sal", status: "expected", dueOn: utc("2027-01-10") },
    ],
    targets: [
      { value: "vault:car", label: "Car expenses", color: null, kind: "vault", vault: { goalType: "RECURRING", dues: [{ dueOn: 0, amount: 1_200_000, cadenceMonths: 12 }] } },
      { value: "vault:unp", label: "Unplanned", color: null, kind: "vault", vault: { goalType: "OPEN_ENDED" } },
      { value: "wallet:w", label: "debit/daily", color: null, kind: "wallet" },
    ],
    ...o,
  }) as unknown as IncomePlan;

describe("vaultsFundedSoon", () => {
  const withRule = plan({ schedules: [schedule({ rules: [carRule] })] });
  it("counts only splits still to land before the period ends", () => {
    expect([...vaultsFundedSoon(withRule, utc("2027-01-25"))]).toEqual(["car"]);
    expect(vaultsFundedSoon(withRule, utc("2026-12-25")).size).toBe(0);
  });
});

const recurring = (o: object) => ({ id: "r1", name: "Mom's Birthday", estimatedAmount: 700_000, covered: 504_545, nextDueDate: utc("2026-12-29"), fundingVaultId: "gifts", fundingVaultName: "Gifts", ...o });
const input = (o: object = {}) =>
  ({ installments: [], bills: [], recurring: [], vaults: [], fundedSoon: new Set(), coveredByLeftover: new Set(), budgetGap: null, toPlan: [], today: new Date("2026-12-22T00:00:00Z"), ...o }) as unknown as HomeTodoInput;

describe("homeTodos", () => {
  it("is empty when nothing needs the user", () => {
    expect(homeTodos(input())).toEqual([]);
  });

  it("asks to fund a cost due soon that's short, and to pay one that's covered", () => {
    const [fund, pay] = homeTodos(input({ recurring: [recurring({}), recurring({ id: "r2", name: "Liquidación", covered: 700_000 })] }));
    expect(fund).toMatchObject({ title: "Fund Mom's Birthday", detail: ["Gifts vault, due Dec 29 · ", 195_455, " short"] });
    expect(pay).toMatchObject({ title: "Pay Liquidación", action: { kind: "pay-recurring", expenseId: "r2" } });
  });

  it("leaves out costs that aren't due soon, but keeps overdue ones", () => {
    const todos = homeTodos(input({ recurring: [recurring({ nextDueDate: utc("2027-03-25") }), recurring({ id: "old", covered: 700_000, nextDueDate: utc("2026-11-01") })] }));
    expect(todos.map((t) => t.key)).toEqual(["pay-old"]);
  });

  it("shows a vault behind once, and not when a split is about to fund it", () => {
    const vaults = [{ id: "car", name: "Car expenses", monthlyNeeded: 90_000 }, { id: "gifts", name: "Gifts", monthlyNeeded: 195_455 }, { id: "ok", name: "December", monthlyNeeded: 353 }];
    expect(homeTodos(input({ vaults, recurring: [recurring({})] })).map((t) => t.key)).toEqual(["fund-r1", "behind-car"]);
    expect(homeTodos(input({ vaults, fundedSoon: new Set(["car", "gifts"]) }))).toEqual([]);
  });

  it("doesn't ask to fund what the leftover card covers, but still asks to pay it", () => {
    const covered = { coveredByLeftover: new Set(["r1"]) };
    expect(homeTodos(input({ ...covered, recurring: [recurring({})] }))).toEqual([]);
    expect(homeTodos(input({ ...covered, recurring: [recurring({ covered: 700_000 })] })).map((t) => t.key)).toEqual(["pay-r1"]);
  });

  it("asks to review a low budget and to plan new costs, last", () => {
    const budgetGap = { categoryId: "m", name: "Supermarket", usual: 1_400, budget: 1_200, months: [] };
    const todos = homeTodos(input({ budgetGap, toPlan: [{ name: "Fish", everyMonths: 4 }] }));
    expect(todos.map((t) => [t.title, t.detail])).toEqual([
      ["Supermarket runs over its budget", ["Budget ", 1_200, ", usual month ", 1_400]],
      ["Plan 1 cost that comes back", ["Fish, every 4 months"]],
    ]);
  });

  it("groups unpaid installments and bills", () => {
    const slot = (description: string, payment: object | null = null) => ({ installment: { description }, amount: 100, payment });
    const todos = homeTodos(input({ installments: [slot("A"), slot("B"), slot("C"), slot("D", { id: "p" })], bills: [{ name: "Gym", amount: 50 }] }));
    expect(todos.map((t) => [t.title, t.detail])).toEqual([["Pay 3 installments", ["A, B +1 · ", 300]], ["Pay 1 bill", ["Gym · ", 50]]]);
  });
});

describe("biggestBudgetGap", () => {
  const cat = (name: string, budget: number, months: (number | null)[]) => ({ id: name, name, budget, months });
  it("picks the widest gap over 10%, by the median month", () => {
    expect(biggestBudgetGap([cat("Gas", 100, [130, 130, 130]), cat("Supermarket", 1_200, [1_400, 1_420, 9_000]), cat("Car", 1_000, [1_050, 1_050, 1_050])], ["Jun", "Jul", "Aug"], new Set())).toMatchObject({ name: "Supermarket", usual: 1_420, months: [{ label: "Jun", spent: 1_400 }, { label: "Jul", spent: 1_420 }, { label: "Aug", spent: 9_000 }] });
  });
  it("needs three months and a budget", () => {
    expect(biggestBudgetGap([cat("Pets", 100, [900, 900, null]), cat("Car", 0, [900, 900, 900])], [], new Set())).toBeNull();
  });
  it("stays quiet about a budget the user kept, until it changes", () => {
    const kept = new Set([budgetKeptKey("Gas", 100)]);
    expect(biggestBudgetGap([cat("Gas", 100, [130, 130, 130])], [], kept)).toBeNull();
    expect(biggestBudgetGap([cat("Gas", 110, [130, 130, 130])], [], kept)?.name).toBe("Gas");
  });
});

describe("comingUp", () => {
  const today = new Date("2026-12-23T00:00:00Z");
  const income = (status: string, day: string) => ({ scheduleId: "s", name: "Salario", status, dueOn: utc(day), expected: 6_000 }) as unknown as IncomeOccurrence;
  const due = (day: string, covered: number, vaultId: string | null = "g") => ({ dueOn: utc(day), covered, cost: { id: day, name: "Mom", amount: 700, vaultId, vaultName: "Gifts" } }) as unknown as DatedCost;
  const next = { month: 1, startsOn: new Date("2026-12-25T00:00:00Z"), bills: [100, 50], installments: [30] };

  it("lists the next 30 days by date, with what comes in and goes out", () => {
    const { items, ...total } = comingUp({ today, next, occurrences: [income("expected", "2027-01-10"), income("received", "2026-12-24"), income("expected", "2027-02-10")], costs: [due("2026-12-29", 400)] });
    expect(items.map((i) => [i.title, i.detail, i.short, i.amount])).toEqual([
      ["January starts", ["2 bills and 1 installment to pay"], 0, -180],
      ["Mom", ["Gifts has ", 400, ", "], 300, -700],
      ["Salario", ["Expected"], 0, 6_000],
    ]);
    expect(total).toEqual({ in: 6_000, out: 880 });
  });

  it("says when a cost is covered or has no vault", () => {
    const { items } = comingUp({ today, next: { ...next, bills: [], installments: [] }, occurrences: [], costs: [due("2026-12-29", 700), due("2026-12-30", 0, null)] });
    expect(items.map((i) => i.detail)).toEqual([["Covered in Gifts"], ["Not in a vault"]]);
  });
});
