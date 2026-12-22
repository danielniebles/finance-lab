import { describe, expect, it } from "vitest";
import { classify, parseAmount, parseCsv, parseDate, parseExport, splitRecorded, toCsv, twinInDebit } from "./moneylover-history-rules.mjs";

const HEADER = "Id,Date,Category,Amount,Currency,Wallet,Note,With,Event,Exclude from report\n";
const day = (iso) => new Date(`${iso}T12:00:00Z`);
const row = (over) => ({ wallet: "Savings", amount: -100_000, note: "", mlCategory: "Withdrawal", excluded: false, date: day("2025-01-10"), ...over });

describe("parsing", () => {
  it("reads Spanish and plain amounts", () => {
    expect(parseAmount("-854098,00")).toBe(-854098);
    expect(parseAmount("-1.854.098,50")).toBe(-1854098.5);
    expect(parseAmount("-70000")).toBe(-70000);
    expect(() => parseAmount("abc")).toThrow();
    expect(() => parseAmount("")).toThrow();
  });

  it("reads day first, at UTC noon, and refuses impossible dates", () => {
    expect(parseDate("12/07/2026").toISOString()).toBe("2026-07-12T12:00:00.000Z");
    expect(() => parseDate("31/02/2025")).toThrow();
    expect(() => parseDate("2025-02-01")).toThrow();
  });

  it("keeps commas, quotes and line breaks inside quotes, and round-trips", () => {
    const rows = [{ a: 'x, "y"\nz', b: "1" }];
    expect(parseCsv(toCsv(["a", "b"], rows))).toEqual(rows);
  });

  it("gives equal rows different ids, stable when MoneyLover renumbers them", () => {
    const line = (id) => `${id},10/06/2025,Phone Bill,-60000,COP,Debit Card,Plan,,,\n`;
    const first = parseExport(HEADER + line(1) + line(2), "Debit Card").map((r) => r.id);
    const again = parseExport(HEADER + line(8) + line(9), "Debit Card").map((r) => r.id);
    expect(new Set(first).size).toBe(2);
    expect(again).toEqual(first);
  });

  it("refuses rows of another wallet", () => {
    expect(() => parseExport(`${HEADER}1,10/06/2025,Pets,-1,COP,Cash,,,,\n`, "Debit Card")).toThrow();
  });
});

describe("classify", () => {
  it("treats excluded rows and own transfers as moves", () => {
    expect(classify(row({ excluded: true })).category).toBe("Outgoing Transfer");
    expect(classify(row({ amount: 5, note: "Received from Debit Card" }))).toEqual({ kind: "transfer", category: "Incoming Transfer" });
  });

  it("keeps money lent to family out of spending, but not gifts to them", () => {
    for (const note of ["Tmp María - Crédito Carro", "Arriendo Maria", "Crédito Bancolombia papá", "Cuota papá "]) {
      expect(classify(row({ note })).kind).toBe("loan");
    }
    expect(classify(row({ note: "Regalo Maria" })).category).toBe("Gifts & Donations");
    expect(classify(row({ note: "Prima mamá" })).category).toBe("Family");
  });

  it("sorts Savings by note, cards first", () => {
    expect(classify(row({ note: "TC Rappi\nSkin care 1 of 2" })).category).toBe("Credit Cards");
    expect(classify(row({ note: "Liquidación Gilma" })).category).toBe("Home Services");
    expect(classify(row({ amount: 9, note: "Liquidación Resolvit" })).category).toBe("Income");
    expect(classify(row({ note: "Alemán tóxico" })).kind).toBe("unsorted");
  });

  it("keeps Debit's own category except card payments filed as bills", () => {
    const debit = (over) => classify(row({ wallet: "Debit Card", mlCategory: "Bills & Utilities", ...over })).category;
    expect(debit({ note: "TC Bancolombia" })).toBe("Credit Cards");
    expect(debit({ note: "Arriendo" })).toBeNull();
    expect(debit({ note: "TC Nu - boletas", mlCategory: "Travel" })).toBeNull();
  });
});

describe("already recorded", () => {
  it("lets each stored row absorb only one", () => {
    const rows = [row({}), row({})];
    expect(splitRecorded(rows, [{ date: day("2025-01-10"), amount: -100_000 }]).fresh).toHaveLength(1);
  });

  it("prefers the same day, then a day apart", () => {
    const next = row({ date: day("2025-01-11") });
    const far = row({ date: day("2025-01-13") });
    const r = splitRecorded([next, far], [{ date: new Date("2025-01-10T00:00:00Z"), amount: -100_000 }]);
    expect(r.shifted).toEqual([next]);
    expect(r.fresh).toEqual([far]);
  });

  it("finds a purchase split across both wallets, preferring the same amount", () => {
    const mine = row({ note: "Impuestos Carro" });
    const debit = (over) => row({ wallet: "Debit Card", note: "Impuesto carro", ...over });
    const near = debit({ amount: -95_000 });
    const same = debit({});
    expect(twinInDebit(mine, [near, same])).toBe(same);
    expect(twinInDebit(mine, [near])).toBe(near);
    expect(twinInDebit(mine, [debit({ note: "Proteína" })])).toBeNull();
    expect(twinInDebit(mine, [debit({ date: day("2025-01-20") })])).toBeNull();
  });
});
