import { afterAll, beforeAll, describe, it, expect } from "vitest";
import {
  addUTCDays,
  appToday,
  appTodayISO,
  appTodayStored,
  currentFinancialMonth,
  financialMonthYear,
  getFinancialPeriodBounds,
  toStoredDay,
  utcDayNumber,
} from "./financial-period-utils";
import { currentPeriodDay, periodToDateWindow, summarizeWindow, type CategorizedFlow } from "./period-comparison-utils";
import { periodProgress } from "./forecast-utils";
import { dueLabel } from "./installment-display";
import { buildSystemPrompt } from "./agent/prompt";

const utc = (y: number, m: number, d: number, h = 0) => new Date(Date.UTC(y, m - 1, d, h));

describe("financialMonthYear", () => {
  it("returns the calendar month when startDay <= 1", () => {
    expect(financialMonthYear(new Date(Date.UTC(2026, 1, 25)), 1)).toEqual({ month: 2, year: 2026 });
  });

  it("keeps a date before startDay in the current calendar month", () => {
    expect(financialMonthYear(new Date(Date.UTC(2026, 1, 24)), 25)).toEqual({ month: 2, year: 2026 });
  });

  it("advances a date on/after startDay to the next calendar month", () => {
    expect(financialMonthYear(new Date(Date.UTC(2026, 1, 25)), 25)).toEqual({ month: 3, year: 2026 });
  });

  it("rolls over the year at December", () => {
    expect(financialMonthYear(new Date(Date.UTC(2026, 11, 25)), 25)).toEqual({ month: 1, year: 2027 });
  });
});

describe("getFinancialPeriodBounds", () => {
  it("returns the exact calendar month when startDay defaults to 1", () => {
    const { start, end } = getFinancialPeriodBounds(3, 2026);
    expect(start).toEqual(new Date(Date.UTC(2026, 2, 1))); // Mar 1
    expect(end).toEqual(new Date(Date.UTC(2026, 3, 1))); // Apr 1 (exclusive)
  });

  it("returns the exact calendar month when startDay is explicitly 1", () => {
    const { start, end } = getFinancialPeriodBounds(3, 2026, 1);
    expect(start).toEqual(new Date(Date.UTC(2026, 2, 1)));
    expect(end).toEqual(new Date(Date.UTC(2026, 3, 1)));
  });

  it("treats startDay <= 1 the same as startDay = 1 (e.g. 0 or negative)", () => {
    const { start, end } = getFinancialPeriodBounds(3, 2026, 0);
    expect(start).toEqual(new Date(Date.UTC(2026, 2, 1)));
    expect(end).toEqual(new Date(Date.UTC(2026, 3, 1)));
  });

  it("shifts the window for a mid-month startDay (startDay=25 → financial March = Feb 25 to Mar 25 exclusive)", () => {
    const { start, end } = getFinancialPeriodBounds(3, 2026, 25);
    expect(start).toEqual(new Date(Date.UTC(2026, 1, 25))); // Feb 25
    expect(end).toEqual(new Date(Date.UTC(2026, 2, 25))); // Mar 25 (exclusive)
  });

  it("handles year rollover backwards (financial January startDay=25 → Dec 25 previous year)", () => {
    const { start, end } = getFinancialPeriodBounds(1, 2026, 25);
    expect(start).toEqual(new Date(Date.UTC(2025, 11, 25))); // Dec 25, 2025
    expect(end).toEqual(new Date(Date.UTC(2026, 0, 25))); // Jan 25, 2026 (exclusive)
  });

  it("is the exact inverse of financialMonthYear's classification at the boundaries (startDay=25)", () => {
    // Feb 24 belongs to financial February; Feb 25 belongs to financial March.
    const febBounds = getFinancialPeriodBounds(2, 2026, 25);
    const marBounds = getFinancialPeriodBounds(3, 2026, 25);

    const feb24 = new Date(Date.UTC(2026, 1, 24)).getTime();
    const feb25 = new Date(Date.UTC(2026, 1, 25)).getTime();

    expect(feb24 >= febBounds.start.getTime() && feb24 < febBounds.end.getTime()).toBe(true);
    expect(feb25 >= marBounds.start.getTime() && feb25 < marBounds.end.getTime()).toBe(true);
    // Feb 25 must NOT be in February's window (that's the whole point of the shift).
    expect(feb25 >= febBounds.start.getTime() && feb25 < febBounds.end.getTime()).toBe(false);
  });
});

// ADR-081: the same stored data must land in the same period whatever the
// server's time zone (Vercel runs in UTC, local dev in Bogotá). Node re-reads
// process.env.TZ on assignment, so each block runs under its own zone.
describe.each(["UTC", "America/Bogota", "Asia/Tokyo"])("under TZ=%s", (tz) => {
  const original = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = tz;
  });
  afterAll(() => {
    process.env.TZ = original;
  });

  it("really runs in that zone", () => {
    const offset = { UTC: 0, "America/Bogota": 300, "Asia/Tokyo": -540 }[tz];
    expect(new Date(Date.UTC(2026, 10, 25)).getTimezoneOffset()).toBe(offset);
  });

  it("puts a date-only value stored at 00:00Z on the start day in the period that starts that day", () => {
    expect(financialMonthYear(utc(2026, 11, 25), 25)).toEqual({ month: 12, year: 2026 });
    const dec = getFinancialPeriodBounds(12, 2026, 25);
    expect(dec.start.toISOString()).toBe("2026-11-25T00:00:00.000Z");
    expect(dec.end.toISOString()).toBe("2026-12-25T00:00:00.000Z");
    expect(utc(2026, 11, 25) >= dec.start).toBe(true);
  });

  it("classifies every stored form of a day (00:00Z, 12:00Z, 17:00Z) on its UTC day", () => {
    for (const h of [0, 12, 17]) {
      expect(financialMonthYear(utc(2026, 11, 24, h), 25)).toEqual({ month: 11, year: 2026 });
      expect(financialMonthYear(utc(2026, 11, 25, h), 25)).toEqual({ month: 12, year: 2026 });
    }
  });

  it("calendar-month bounds (startDay 1) are UTC midnights too", () => {
    const { start, end } = getFinancialPeriodBounds(1, 2027, 1);
    expect(start.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-02-01T00:00:00.000Z");
  });

  it("gives November and December the same totals for the Nov 25 rows", () => {
    // The four Daily rows dated 2026-11-25 that prod and local dev disagreed on.
    const flows: CategorizedFlow[] = [268_703, 35_936, 116_850, 43_500].map((a) => ({
      date: utc(2026, 11, 25),
      amount: -a,
      category: "Daily",
      isTransfer: false,
    }));
    flows.push({ date: utc(2026, 11, 24, 17), amount: -10_000, category: "Daily", isTransfer: false });
    const nov = summarizeWindow(flows, periodToDateWindow(11, 2026, 31, 25));
    const dec = summarizeWindow(flows, periodToDateWindow(12, 2026, 31, 25));
    expect(nov.spend).toBe(10_000);
    expect(dec.spend).toBe(464_989);
  });

  it("today is the calendar date in Bogotá, as UTC midnight", () => {
    // 9pm Dec 24 in Bogotá (02:00Z Dec 25): still December's last day.
    expect(appToday(utc(2026, 12, 25, 2)).toISOString()).toBe("2026-12-24T00:00:00.000Z");
    expect(currentFinancialMonth(25, utc(2026, 12, 25, 2))).toEqual({ month: 12, year: 2026 });
    expect(currentPeriodDay(utc(2026, 12, 25, 2), 25)).toEqual({ month: 12, year: 2026, day: 30 });
    // Midnight in Bogotá (05:00Z): January's first day.
    expect(currentFinancialMonth(25, utc(2026, 12, 25, 5))).toEqual({ month: 1, year: 2027 });
    expect(currentPeriodDay(utc(2026, 12, 25, 5), 25)).toEqual({ month: 1, year: 2027, day: 1 });
  });

  it("period progress counts Bogotá days against the UTC bounds", () => {
    const { start, end } = getFinancialPeriodBounds(12, 2026, 25);
    expect(periodProgress(utc(2026, 11, 25, 6), start, end)).toEqual({ daysElapsed: 1, daysInPeriod: 30 });
    expect(periodProgress(utc(2026, 11, 25, 2), start, end)).toBeNull(); // 9pm Nov 24 in Bogotá
  });

  it("an entry written at 9pm Bogotá on the 24th is stored on the 24th, in the current period", () => {
    const ninePm = utc(2026, 12, 25, 2);
    expect(appTodayISO(ninePm)).toBe("2026-12-24");
    expect(appTodayStored(ninePm).toISOString()).toBe("2026-12-24T12:00:00.000Z");
    expect(toStoredDay(undefined, ninePm).toISOString()).toBe("2026-12-24T12:00:00.000Z");
    expect(financialMonthYear(appTodayStored(ninePm), 25)).toEqual({ month: 12, year: 2026 });
  });

  it("stores Advisor/Telegram dates at UTC noon of the intended day", () => {
    expect(toStoredDay("2026-11-25").toISOString()).toBe("2026-11-25T12:00:00.000Z");
    expect(toStoredDay("2026-12-25T02:00:00Z").toISOString()).toBe("2026-12-24T12:00:00.000Z");
    expect(toStoredDay(utc(2026, 11, 25, 17)).toISOString()).toBe("2026-11-25T12:00:00.000Z");
    expect(Number.isNaN(toStoredDay("not-a-date").getTime())).toBe(true);
  });

  it("due labels and the Advisor's date use today in Bogotá", () => {
    const ninePm = utc(2026, 12, 25, 2);
    expect(dueLabel(24, 12, 2026, ninePm)).toEqual({ label: "Due today", tone: "danger" });
    expect(buildSystemPrompt({ now: ninePm })).toMatch(/December 24|24 December|24 de diciembre/);
  });

  it("day helpers work on UTC days", () => {
    expect(utcDayNumber(utc(2026, 11, 25, 17)) - utcDayNumber(utc(2026, 11, 24, 23))).toBe(1);
    expect(addUTCDays(utc(2026, 11, 25, 17), 1).toISOString()).toBe("2026-11-26T00:00:00.000Z");
  });
});
