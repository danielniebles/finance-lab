import { describe, expect, it } from "vitest";
import { costKey, detectYearlyCosts, isPlanned, type CostRow } from "./yearly-costs";

const row = (iso: string, amount: number, note: string, extra: Partial<CostRow> = {}): CostRow => ({
  date: new Date(`${iso}T12:00:00Z`),
  amount,
  categoryId: "home",
  category: "Home Services",
  note,
  ...extra,
});
const today = new Date("2026-12-22T00:00:00Z");
const day = (d: Date) => d.toISOString().slice(0, 10);

const MOM_NOTE = "Prima mamá";
const CAR_NOTE = "Impuestos Carro";
const MOM = [row("2024-06-29", 800_000, MOM_NOTE), row("2025-06-25", 500_000, MOM_NOTE), row("2026-07-04", 700_000, MOM_NOTE), row("2026-12-10", 600_000, MOM_NOTE)];

describe("costKey", () => {
  it("ignores accents, plurals, numbers and punctuation", () => {
    expect(costKey(CAR_NOTE)).toBe(costKey("impuesto carro 2026"));
    expect(costKey("  ")).toBe("");
    expect(costKey(null)).toBe("");
  });
});

describe("detectYearlyCosts", () => {
  it("finds a cost paid every year", () => {
    const [c] = detectYearlyCosts([row("2025-02-03", 432_000, "Liquidación Gilma"), row("2026-02-10", 600_000, "Liquidación Gilma")], today);
    expect(c).toMatchObject({ name: "Liquidación Gilma", amount: 600_000, everyMonths: 12, times: 2 });
    expect(day(c.nextOn)).toBe("2027-02-10");
  });

  it("adds up a cost paid in parts and accepts a skipped year", () => {
    const [c] = detectYearlyCosts(
      [row("2023-06-01", 633_000, CAR_NOTE), row("2024-05-24", 665_000, CAR_NOTE), row("2026-06-25", 414_000, "Impuesto carro"), row("2026-06-25", 414_000, CAR_NOTE)],
      today,
    );
    expect(c).toMatchObject({ amount: 828_000, everyMonths: 12, times: 3 });
  });

  it("reads a mix of yearly and half-yearly gaps as twice a year, at the last year's average", () => {
    const [c] = detectYearlyCosts(MOM, today);
    expect(c).toMatchObject({ amount: 650_000, everyMonths: 6 });
    expect(day(c.nextOn)).toBe("2027-06-10");
  });

  it("leaves out everyday Essentials, but not one paid now and then", () => {
    const market = { categoryId: "market", category: "Supermarket", block: "ESSENTIAL" };
    const car = { categoryId: "car", category: "Car", block: "ESSENTIAL" };
    const everyday = Array.from({ length: 12 }, (_, i) => row(`2026-${String(i + 1).padStart(2, "0")}-10`, 300_000, `Mercado ${"abcdefghijkl"[i]}`, market));
    const meat = ["2025-07-10", "2026-01-12", "2026-07-16"].map((d) => row(d, 180_000, "Carne", market));
    const tax = ["2025-06-20", "2026-06-25"].map((d) => row(d, 828_000, CAR_NOTE, car));
    expect(detectYearlyCosts([...everyday, ...meat, ...tax], today).map((c) => c.name)).toEqual([CAR_NOTE]);
  });

  it("leaves out monthly, one-off, small, irregular and stopped costs", () => {
    const monthly = Array.from({ length: 12 }, (_, i) => row(`2026-${String(i + 1).padStart(2, "0")}-10`, 1_000_000, "Cuota mamá"));
    const found = detectYearlyCosts(
      [
        ...monthly,
        row("2026-05-14", 834_460, "Aceite y frenos"),
        row("2025-03-01", 40_000, "Dominio"),
        row("2026-03-01", 40_000, "Dominio"),
        row("2025-04-06", 200_000, "Salón social"),
        row("2025-10-06", 200_000, "Salón social"),
        row("2025-03-27", 289_000, "Predial"),
        row("2026-12-14", 303_000, "Predial"),
        row("2023-03-01", 500_000, "Curso"),
        row("2024-03-01", 500_000, "Curso"),
      ],
      today,
    );
    expect(found).toEqual([]);
  });
});

describe("isPlanned", () => {
  const [mom] = detectYearlyCosts(MOM, today);
  it("matches a payment line by name, or an expense by name or by category and date", () => {
    expect(isPlanned(mom, [], ["Prima Mama"])).toBe(true);
    expect(isPlanned(mom, [{ name: MOM_NOTE, categoryId: null, nextDueDate: new Date("2028-01-01") }], [])).toBe(true);
    expect(isPlanned(mom, [{ name: "Regalo", categoryId: "home", nextDueDate: new Date("2027-06-29") }], [])).toBe(true);
    expect(isPlanned(mom, [{ name: "Regalo", categoryId: "gifts", nextDueDate: new Date("2027-06-29") }], ["Otro"])).toBe(false);
  });
});
