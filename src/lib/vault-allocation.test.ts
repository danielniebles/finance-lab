import { describe, expect, it } from "vitest";
import {
  envelopeTotals,
  fundingChunks,
  planVaultPayment,
  readEnvelopes,
  reprioritize,
  shortfallsAfterPaying,
  splitDeposit,
  splitWithdrawal,
  vaultCoverage,
  type EnvelopeItem,
} from "./vault-allocation";

const day = (iso: string) => new Date(`${iso}T12:00:00`);
const dec = { month: 12, year: 2026 };

const item = (id: string, estimatedAmount: number, due: string, extra: Partial<EnvelopeItem> = {}): EnvelopeItem => ({
  id,
  name: id,
  estimatedAmount,
  nextDueDate: day(due),
  vaultPriority: null,
  earmarked: 0,
  receivedThisMonth: 0,
  ...extra,
});

// Car expenses: Tecno due in March (4 months), SOAT in August (9 months).
const tecno = item("tecno", 350_000, "2027-03-25");
const soat = item("soat", 697_400, "2027-08-20");

describe("envelopeTotals", () => {
  it("sums every earmark and this month's deposits apart", () => {
    const out = envelopeTotals(
      [
        { amount: 100_000, date: day("2026-11-05") },
        { amount: 80_000, date: day("2026-12-03") },
        { amount: -50_000, date: day("2026-12-10") },
      ],
      dec,
    );
    expect(out).toEqual({ earmarked: 130_000, receivedThisMonth: 80_000 });
  });
});

describe("readEnvelopes", () => {
  it("gives each expense its own envelope", () => {
    const { lines, unassigned } = readEnvelopes(300_000, [
      { ...tecno, earmarked: 175_000 },
      { ...soat, earmarked: 125_000 },
    ]);
    expect(lines.map((l) => [l.id, l.own, l.covered])).toEqual([
      ["tecno", 175_000, 175_000],
      ["soat", 125_000, 125_000],
    ]);
    expect(unassigned).toBe(0);
  });

  it("lets unassigned money cover in coverage order", () => {
    const { lines, unassigned } = readEnvelopes(500_000, [tecno, soat]);
    expect(lines.map((l) => [l.id, l.own, l.covered])).toEqual([
      ["tecno", 0, 350_000],
      ["soat", 0, 150_000],
    ]);
    expect(unassigned).toBe(500_000);
  });

  it("caps an envelope at its amount and frees the rest", () => {
    const { lines, unassigned } = readEnvelopes(400_000, [{ ...tecno, earmarked: 400_000 }, soat]);
    expect(lines.map((l) => [l.id, l.own, l.covered])).toEqual([
      ["tecno", 350_000, 350_000],
      ["soat", 0, 50_000],
    ]);
    expect(unassigned).toBe(50_000);
  });

  it("trims the last envelopes when the balance can't back them", () => {
    const { lines } = readEnvelopes(200_000, [
      { ...tecno, earmarked: 150_000 },
      { ...soat, earmarked: 150_000 },
    ]);
    expect(lines.map((l) => l.own)).toEqual([150_000, 50_000]);
  });
});

describe("vaultCoverage", () => {
  it("asks for nothing before an expense starts, then spreads what's left (ADR-092)", () => {
    const planned = { ...tecno, startsOn: day("2026-12-25") };
    expect(vaultCoverage(0, [planned], { ...dec, startDay: 25 }).stillNeeded).toBe(0);
    const jan = vaultCoverage(0, [planned], { month: 1, year: 2027, startDay: 25 });
    expect(jan.stillNeeded).toBeCloseTo(vaultCoverage(0, [tecno], { month: 1, year: 2027, startDay: 25 }).stillNeeded);
    expect(jan.stillNeeded).toBeGreaterThan(0);
  });

  it("asks each expense its uncovered part spread to its due date", () => {
    const out = vaultCoverage(0, [tecno, soat], dec);
    expect(out.lines.map((l) => [l.id, l.setAside])).toEqual([
      ["tecno", 87_500],
      ["soat", 697_400 / 9],
    ]);
    expect(out.stillNeeded).toBeCloseTo(87_500 + 697_400 / 9);
  });

  it("keeps the ask fixed once this month's deposit is in", () => {
    const out = vaultCoverage(87_500, [{ ...tecno, earmarked: 87_500, receivedThisMonth: 87_500 }, soat], dec);
    expect(out.lines[0].setAside).toBe(87_500);
    expect(out.lines[0].stillNeeded).toBe(0);
    expect(out.stillNeeded).toBeCloseTo(697_400 / 9);
  });

  it("asks less for what the envelope held at the start of the month", () => {
    const out = vaultCoverage(175_000, [{ ...tecno, earmarked: 175_000 }], dec);
    expect(out.lines[0].setAside).toBe(43_750);
  });
});

describe("splitDeposit", () => {
  const lines = (balance: number, items: EnvelopeItem[]) => vaultCoverage(balance, items, dec).lines;

  it("fills every expense's ask side by side", () => {
    const { byExpense, unassigned } = splitDeposit(87_500 + 697_400 / 9, lines(0, [tecno, soat]));
    expect(byExpense.get("tecno")).toBeCloseTo(87_500);
    expect(byExpense.get("soat")).toBeCloseTo(697_400 / 9);
    expect(unassigned).toBe(0);
  });

  it("shares a short deposit in proportion to each ask", () => {
    const total = 87_500 + 697_400 / 9;
    const { byExpense } = splitDeposit(total / 2, lines(0, [tecno, soat]));
    expect(byExpense.get("tecno")).toBeCloseTo(87_500 / 2);
    expect(byExpense.get("soat")).toBeCloseTo(697_400 / 18);
  });

  it("puts extra money in coverage order and leaves the rest unassigned", () => {
    const { byExpense, unassigned } = splitDeposit(1_100_000, lines(0, [tecno, soat]));
    expect(byExpense.get("tecno")).toBeCloseTo(350_000);
    expect(byExpense.get("soat")).toBeCloseTo(697_400);
    expect(unassigned).toBeCloseTo(52_600);
  });
});

describe("a cycle of monthly deposits", () => {
  it("grows both envelopes together and leaves SOAT its share when Tecno is paid", () => {
    let balance = 0;
    let items = [tecno, soat];
    for (const month of [12, 1, 2, 3]) {
      const period = { month, year: month === 12 ? 2026 : 2027 };
      const fresh = items.map((i) => ({ ...i, receivedThisMonth: 0 }));
      const { lines, stillNeeded } = vaultCoverage(balance, fresh, period);
      const { byExpense } = splitDeposit(stillNeeded, lines);
      balance += stillNeeded;
      items = fresh.map((i) => ({ ...i, earmarked: i.earmarked + (byExpense.get(i.id) ?? 0) }));
    }
    expect(items[0].earmarked).toBeCloseTo(350_000);
    expect(items[1].earmarked).toBeCloseTo((697_400 / 9) * 4);
    expect(shortfallsAfterPaying(balance, items, "tecno", 350_000)).toEqual([]);
  });
});

describe("splitWithdrawal", () => {
  const read = readEnvelopes(400_000, [
    { ...tecno, earmarked: 200_000 },
    { ...soat, earmarked: 150_000 },
  ]);

  it("empties the paid expense's envelope, then unassigned, then the others from the last", () => {
    expect([...splitWithdrawal(380_000, read, "tecno")]).toEqual([
      ["tecno", 200_000],
      ["soat", 130_000],
    ]);
  });

  it("takes a plain withdrawal from unassigned money first", () => {
    expect([...splitWithdrawal(30_000, read, null)]).toEqual([]);
    expect([...splitWithdrawal(80_000, read, null)]).toEqual([["soat", 30_000]]);
  });
});

describe("shortfallsAfterPaying", () => {
  const items = [
    { ...tecno, earmarked: 200_000 },
    { ...soat, earmarked: 150_000 },
  ];

  it("is empty while the payment fits the expense's envelope", () => {
    expect(shortfallsAfterPaying(350_000, items, "tecno", 200_000)).toEqual([]);
  });

  it("names the expense that ends short and by how much", () => {
    expect(shortfallsAfterPaying(350_000, items, "tecno", 350_000)).toEqual([
      { id: "soat", name: "soat", dueDate: soat.nextDueDate, lost: 150_000 },
    ]);
  });
});

describe("fundingChunks", () => {
  const lines = (items: (EnvelopeItem & { appCategoryId: string | null })[]) =>
    vaultCoverage(0, items, dec).lines;

  it("records each envelope's part under its expense's category", () => {
    const out = fundingChunks(
      87_500 + 697_400 / 9,
      lines([
        { ...tecno, appCategoryId: "car" },
        { ...soat, appCategoryId: "insurance" },
      ]),
      "fallback",
    );
    expect(out.map((c) => [c.categoryId, Math.round(c.amount), c.earmarks.map((e) => e.id)])).toEqual([
      ["car", 87_500, ["tecno"]],
      ["insurance", 77_489, ["soat"]],
    ]);
  });

  it("sends uncategorized envelopes and unassigned money to the fallback", () => {
    const out = fundingChunks(
      1_100_000,
      lines([
        { ...tecno, appCategoryId: "car" },
        { ...soat, appCategoryId: null },
      ]),
      "vault-cat",
    );
    expect(out.map((c) => [c.categoryId, Math.round(c.amount)])).toEqual([
      ["vault-cat", 750_000],
      ["car", 350_000],
    ]);
    expect(out[0].earmarks.map((e) => e.id)).toEqual(["soat"]);
  });

  it("uses only the fallback for a vault without expenses", () => {
    expect(fundingChunks(50_000, [], "goal")).toEqual([{ categoryId: "goal", amount: 50_000, earmarks: [] }]);
  });
});

describe("reprioritize", () => {
  it("swaps with the neighbour and numbers every expense", () => {
    expect([...reprioritize([tecno, soat], "soat", "up").entries()]).toEqual([
      ["soat", 0],
      ["tecno", 1],
    ]);
  });

  it("leaves the order alone at the edge", () => {
    expect([...reprioritize([tecno, soat], "tecno", "up").entries()]).toEqual([
      ["tecno", 0],
      ["soat", 1],
    ]);
  });
});

describe("planVaultPayment", () => {
  const items = [
    { ...tecno, earmarked: 200_000 },
    { ...soat, earmarked: 150_000 },
  ];

  it("needs no top-up while the balance covers it", () => {
    const plan = planVaultPayment(350_000, items, [{ expenseId: "tecno", amount: 200_000 }]);
    expect(plan).toMatchObject({ topUp: 0, topUpShares: [0], endBalance: 150_000, shortfalls: [] });
  });

  it("agrees with shortfallsAfterPaying for one payment", () => {
    const plan = planVaultPayment(350_000, items, [{ expenseId: "tecno", amount: 300_000 }]);
    expect(plan.shortfalls).toEqual(shortfallsAfterPaying(350_000, items, "tecno", 300_000));
  });

  it("tops up only what the balance lacks, leaving the others short", () => {
    const plan = planVaultPayment(350_000, items, [{ expenseId: "tecno", amount: 400_000 }]);
    expect(plan).toMatchObject({ total: 400_000, topUp: 50_000, topUpShares: [50_000], endBalance: 0 });
    expect(plan.shortfalls.map((s) => [s.id, s.lost])).toEqual([["soat", 150_000]]);
  });

  it("shares the top-up by what each payment lacks, adding up to the peso", () => {
    const plan = planVaultPayment(350_000, items, [
      { expenseId: "tecno", amount: 300_000 },
      { expenseId: "soat", amount: 350_001 },
    ]);
    expect(plan.topUpShares.map(Math.round)).toEqual([100_000, 200_001]);
    expect(plan.topUpShares.reduce((s, v) => s + v, 0)).toBe(plan.topUp);
    expect(plan.shortfalls).toEqual([]);
  });

  it("tops up everything for an empty vault", () => {
    const plan = planVaultPayment(0, [tecno], [{ expenseId: null, amount: 80_000 }]);
    expect(plan).toMatchObject({ topUp: 80_000, topUpShares: [80_000], endBalance: 0 });
  });

  it("says what a paid expense keeps for its next cycle", () => {
    const plan = planVaultPayment(350_000, items, [{ expenseId: "tecno", amount: 120_000 }]);
    expect(plan.leftFor.get("tecno")).toBe(80_000);
  });
});
