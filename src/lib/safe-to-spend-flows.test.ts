import { describe, expect, it } from "vitest";
import {
  flowKey,
  inferCardPayments,
  cardInNote,
  inferCardBills,
  inferExpectedIncome,
  median,
  suggestInstallments,
  type FlowOccurrence,
} from "./safe-to-spend-flows";

const periodStart = new Date(2026, 10, 25);
let seq = 0;
const WATCH = "Apple Watch";
const NOMINA = "Nómina";
function o(name: string, periodsAgo: number, dayInPeriod: number, amount: number): FlowOccurrence {
  const date = new Date(2026, 10 - periodsAgo, 25 + dayInPeriod);
  return { id: `t${seq++}`, key: flowKey(name), name, periodsAgo, dayInPeriod, date, amount };
}

describe("flowKey / median", () => {
  it("normalises notes", () => {
    expect(flowKey("Nu - Lila")).toBe("nu");
    expect(flowKey("  Nómina Whirlpool ")).toBe("nómina whirlpool");
    expect(flowKey(null)).toBe("");
  });
  it("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
});

describe("inferExpectedIncome", () => {
  // Payday salary on day 0 and a mid-period payroll around day 15, same note.
  const history = [
    o(NOMINA, 3, 0, 7_025_420),
    o(NOMINA, 3, 16, 6_262_480),
    o(NOMINA, 2, 1, 7_025_420),
    o(NOMINA, 2, 14, 6_242_480),
    o(NOMINA, 1, 0, 7_025_420),
    o(NOMINA, 1, 16, 6_262_480),
    o(NOMINA, 0, 0, 7_025_420),
  ];

  it("expects the mid-period payroll, not the one already received", () => {
    const r = inferExpectedIncome(history, 12, periodStart);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ amount: 6_262_480, dayInPeriod: 16, status: "expected" });
    expect(r[0].expectedOn).toEqual(new Date(Date.UTC(2026, 11, 11)));
  });

  it("is late 3+ days past its day", () => {
    expect(inferExpectedIncome(history, 20, periodStart)[0].status).toBe("late");
    expect(inferExpectedIncome(history, 19, periodStart)[0].status).toBe("expected");
  });

  it("drops it once it lands", () => {
    expect(inferExpectedIncome([...history, o(NOMINA, 0, 15, 6_262_480)], 16, periodStart)).toEqual([]);
  });

  it("needs all 3 past periods", () => {
    expect(inferExpectedIncome([o("Bonus", 1, 5, 100), o("Bonus", 2, 5, 100)], 1, periodStart)).toEqual([]);
  });
});

describe("inferCardPayments", () => {
  it("counts keys paid in 2 of the last 3 periods and not yet now, at the median", () => {
    const r = inferCardPayments(
      [
        o("Falabella", 3, 16, 255_313),
        o("Falabella", 2, 14, 254_167),
        o("Nu", 1, 16, 140_828),
        o("Mueble", 1, 16, 242_478),
        o(WATCH, 2, 14, 196_295),
        o(WATCH, 1, 16, 196_294),
        o(WATCH, 0, 2, 196_294),
      ],
      periodStart,
    );
    expect(r.map((x) => [x.name, x.amount])).toEqual([["Falabella", 254_740]]);
  });
});

describe("suggestInstallments", () => {
  const occ = [
    o(WATCH, 2, 14, 196_295),
    o(WATCH, 1, 16, 196_294),
    o("Cuota mueble", 1, 16, 242_478),
    o("Nu", 2, 16, 107_245),
    o("Nu", 1, 16, 140_828),
    o("Cuota iPhone - Apple Watch", 3, 17, 302_877),
  ];

  it("suggests repeating amounts and 'cuota' notes paid lately", () => {
    const r = suggestInstallments(occ, new Set());
    expect(r.map((s) => [s.name, s.reason])).toEqual([
      ["Cuota mueble", "cuota"],
      [WATCH, "repeats"],
    ]);
    expect(r[1].payments.map((p) => p.amount)).toEqual([196_295, 196_294]);
  });

  it("skips dismissed keys", () => {
    expect(suggestInstallments(occ, new Set(["apple watch", "cuota mueble"]))).toEqual([]);
  });
});

describe("card bills by card (ADR-083)", () => {
  const start = new Date(Date.UTC(2026, 10, 25));
  const occ = (key: string, periodsAgo: number, amount: number): FlowOccurrence => ({
    id: `${key}-${periodsAgo}`,
    key,
    name: key === "fal" ? "Falabella" : "Nu",
    periodsAgo,
    dayInPeriod: 15,
    date: new Date(Date.UTC(2026, 10 - periodsAgo, 10)),
    amount,
  });

  it("finds the card a note names as a whole word", () => {
    const cards = [{ name: "Nu" }, { name: "Falabella" }];
    expect(cardInNote("Nu - Lila", cards)?.name).toBe("Nu");
    expect(cardInNote("Pago FALABELLA", cards)?.name).toBe("Falabella");
    expect(cardInNote("Menu nuevo", cards)).toBeNull();
    expect(cardInNote(null, cards)).toBeNull();
  });

  it("a card paid this period is done, even through installment slots", () => {
    const r = inferCardBills([occ("fal", 3, 255_313), occ("fal", 2, 254_167), occ("fal", 1, 242_478), occ("fal", 0, 242_478)], start, new Map());
    expect(r).toEqual([]);
  });

  it("not paid yet: the usual bill less its slots still due", () => {
    const history = [occ("nu", 3, 107_245), occ("nu", 1, 140_828)];
    expect(inferCardBills(history, start, new Map([["nu", 94_198]])).map((f) => [f.name, f.amount])).toEqual([["Nu", 29_838.5]]);
    expect(inferCardBills(history, start, new Map([["nu", 200_000]]))).toEqual([]);
  });

  // A card holding only the iPhone's slot showed "-$ 1" (2026-12-25).
  it("ignores a leftover within 2% of the usual bill", () => {
    const history = [occ("dav", 3, 196_295), occ("dav", 2, 196_294), occ("dav", 1, 198_669)];
    expect(inferCardBills(history, start, new Map([["dav", 196_294]]))).toEqual([]);
    expect(inferCardBills(history, start, new Map([["dav", 190_000]]))).toMatchObject([{ amount: 6_295 }]);
  });
});
