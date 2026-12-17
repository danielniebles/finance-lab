// Pure date-math utilities for resolving "financial month" period boundaries —
// client-safe, no DB imports. Mirrors the vault-utils.ts / forecast-utils.ts
// pattern of small, pure, testable helper modules.
//
// The app's "month" is not necessarily the calendar month: FINANCIAL_MONTH_START_DAY
// lets a period start mid-month, e.g. startDay=25 means the period for
// financial month "March" runs Feb 25 → Mar 24. financialMonthYear classifies
// a single date into its financial (month, year); getFinancialPeriodBounds is
// the inverse — given a target (month, year), compute the date bounds so
// callers can filter transactions by date range instead of by ImportBatch.
//
// Time zones (ADR-081): a stored date's calendar day is its UTC day. Date-only
// values are stored at 00:00Z (Advisor/Telegram), 12:00Z (income) or 17:00Z
// (manual entry, noon Bogotá) — all on the intended UTC day — and the UI
// already formats dates with timeZone "UTC". So bounds are UTC midnights and
// classification reads UTC fields: the result never depends on the server's
// time zone. "Today", in contrast, is the calendar date in Bogotá (appToday),
// so the period doesn't roll over at 7pm local time.

/** The user's time zone: decides what "today" is. Colombia has no DST. */
export const APP_TIME_ZONE = "America/Bogota";

const DAY_MS = 86_400_000;

const todayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's calendar date in APP_TIME_ZONE, as UTC midnight (the form stored dates take). */
export function appToday(now: Date = new Date()): Date {
  const parts = todayFormat.formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
}

/** Today's calendar date in APP_TIME_ZONE as "YYYY-MM-DD". */
export function appTodayISO(now: Date = new Date()): string {
  return appToday(now).toISOString().slice(0, 10);
}

/**
 * Stored form of a calendar day written by the server: UTC noon of that day,
 * on the same day in every zone from UTC−11 to UTC+11 (ADR-081). Takes a
 * day as UTC midnight (appToday, getFinancialPeriodBounds).
 */
export function storedDay(day: Date): Date {
  return new Date(utcDayNumber(day) * DAY_MS + DAY_MS / 2);
}

/** Today (in APP_TIME_ZONE) in its stored form: for date fields defaulting to "now". */
export function appTodayStored(now: Date = new Date()): Date {
  return storedDay(appToday(now));
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A date the Advisor or Telegram hands over, in its stored form: "YYYY-MM-DD"
 * is that day; a full timestamp is its day in APP_TIME_ZONE; missing is
 * today. An unparseable value stays an Invalid Date, as `new Date(value)` was.
 */
export function toStoredDay(value: string | Date | null | undefined, now: Date = new Date()): Date {
  if (value === null || value === undefined || value === "") return appTodayStored(now);
  const iso = typeof value === "string" ? ISO_DAY.exec(value) : null;
  if (iso) return storedDay(new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))));
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? instant : appTodayStored(instant);
}

/** Whole days since the epoch of a stored date's UTC calendar day. */
export function utcDayNumber(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

/** UTC midnight `days` calendar days after `date`'s UTC day. */
export function addUTCDays(date: Date, days: number): Date {
  return new Date((utcDayNumber(date) + days) * DAY_MS);
}

/**
 * Given a stored date, returns the financial month and year it belongs to,
 * reading its UTC calendar day. If the day >= startDay, the date falls in the
 * *next* calendar month's financial period. E.g. with startDay=25, Feb 25 →
 * financial month March. For "now", use currentFinancialMonth.
 */
export function financialMonthYear(date: Date, startDay: number): { month: number; year: number } {
  const day = date.getUTCDate();
  const calMonth = date.getUTCMonth() + 1; // 1-based
  const calYear = date.getUTCFullYear();

  if (startDay <= 1 || day < startDay) {
    return { month: calMonth, year: calYear };
  }

  // Advance by one month
  if (calMonth === 12) {
    return { month: 1, year: calYear + 1 };
  }
  return { month: calMonth + 1, year: calYear };
}

/** The financial month today (in APP_TIME_ZONE) belongs to. */
export function currentFinancialMonth(startDay: number, now: Date = new Date()): { month: number; year: number } {
  return financialMonthYear(appToday(now), startDay);
}

/**
 * Given a financial month/year and the configured start day, returns the
 * half-open UTC range `[start, end)` that the period covers.
 *
 * - `start` is `startDay` of the previous calendar month, 00:00Z (inclusive).
 * - `end` is `startDay` of the target calendar month, 00:00Z (exclusive).
 *
 * When `startDay <= 1`, the period is exactly the calendar month
 * (`[1st 00:00Z, 1st of next month 00:00Z)`), matching financialMonthYear's
 * behavior of treating every day as belonging to its own calendar month.
 *
 * Use as `date >= start && date < end` (Prisma: `{ gte: start, lt: end }`).
 */
export function getFinancialPeriodBounds(
  month: number,
  year: number,
  startDay = 1,
): { start: Date; end: Date } {
  // startDay <= 1 means every day belongs to its own calendar month (no
  // "advance" — see financialMonthYear's early-return branch), so the period
  // is exactly [1st of month, 1st of next month).
  if (startDay <= 1) {
    return {
      start: new Date(Date.UTC(year, month - 1, 1)),
      end: new Date(Date.UTC(year, month, 1)),
    };
  }

  // Otherwise the period runs from `startDay` of the previous calendar month
  // (inclusive) to `startDay` of the target calendar month (exclusive) — e.g.
  // startDay=25 means financial March = [Feb 25, Mar 25).
  return {
    start: new Date(Date.UTC(year, month - 2, startDay)),
    end: new Date(Date.UTC(year, month - 1, startDay)),
  };
}
