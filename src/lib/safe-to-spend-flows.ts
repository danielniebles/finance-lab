// Flows Safe to spend infers from history (ADR-068): income expected before
// payday, card payments still to come, and repeating card payments that look
// like installments. Pure and client-safe; the query layer builds the
// occurrences from transactions.

import { addUTCDays } from "@/lib/financial-period-utils";

export type FlowOccurrence = {
  /** Transaction id, used to link past payments when making an installment. */
  id: string;
  /** Normalised grouping key (see flowKey). */
  key: string;
  /** Display name: the note as written. */
  name: string;
  /** 0 = this period, 1..3 = previous periods. */
  periodsAgo: number;
  /** Days since that period's first day. */
  dayInPeriod: number;
  date: Date;
  /** Always positive. */
  amount: number;
};

export type ExpectedFlow = {
  key: string;
  name: string;
  amount: number;
  /** Median day in the period. */
  dayInPeriod: number;
  expectedOn: Date;
  status: "expected" | "late";
  /** "declared" when it comes from an income schedule (ADR-069); inferred otherwise. */
  source?: "declared" | "inferred";
};

export type InstallmentSuggestion = {
  key: string;
  name: string;
  /** Latest payment's amount. */
  amount: number;
  reason: "repeats" | "cuota";
  payments: { id: string; date: Date; amount: number }[];
};

const PAST_PERIODS = 3;
const INCOME_DAY_TOLERANCE = 3;
const LATE_AFTER_DAYS = 3;
const CARD_MIN_PERIODS = 2;
const SAME_AMOUNT_TOLERANCE = 0.02;

/** "Nu - Lila" → "nu"; "  Nómina Whirlpool " → "nómina whirlpool". */
export function flowKey(note: string | null): string {
  return (note ?? "").split(" - ")[0].trim().toLowerCase();
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function byKey(occurrences: FlowOccurrence[]): Map<string, FlowOccurrence[]> {
  const map = new Map<string, FlowOccurrence[]>();
  for (const o of occurrences) {
    if (!o.key) continue;
    map.set(o.key, [...(map.get(o.key) ?? []), o]);
  }
  return map;
}

/** Groups past occurrences whose day in the period is within the tolerance of the slot's first one. */
function daySlots(past: FlowOccurrence[]): FlowOccurrence[][] {
  const slots: FlowOccurrence[][] = [];
  for (const o of [...past].sort((a, b) => a.dayInPeriod - b.dayInPeriod)) {
    const slot = slots.find((s) => Math.abs(s[0].dayInPeriod - o.dayInPeriod) <= INCOME_DAY_TOLERANCE);
    if (slot) slot.push(o);
    else slots.push([o]);
  }
  return slots;
}

function distinctPeriods(list: FlowOccurrence[]): number {
  return new Set(list.map((o) => o.periodsAgo)).size;
}

function incomeFromSlot(slot: FlowOccurrence[], current: FlowOccurrence[], todayDay: number, periodStart: Date): ExpectedFlow | null {
  if (distinctPeriods(slot) < PAST_PERIODS) return null;
  const day = Math.round(median(slot.map((o) => o.dayInPeriod)));
  if (current.some((c) => Math.abs(c.dayInPeriod - day) <= INCOME_DAY_TOLERANCE)) return null;
  return {
    key: slot[0].key,
    name: slot[slot.length - 1].name,
    amount: median(slot.map((o) => o.amount)),
    dayInPeriod: day,
    expectedOn: addUTCDays(periodStart, day),
    status: todayDay > day + LATE_AFTER_DAYS ? "late" : "expected",
  };
}

/**
 * Income that arrived around the same day in each of the last 3 periods and
 * hasn't landed yet this period. Late once today is 3+ days past its day.
 */
export function inferExpectedIncome(occurrences: FlowOccurrence[], todayDay: number, periodStart: Date): ExpectedFlow[] {
  const result: ExpectedFlow[] = [];
  for (const list of byKey(occurrences).values()) {
    const past = list.filter((o) => o.periodsAgo >= 1 && o.periodsAgo <= PAST_PERIODS);
    const current = list.filter((o) => o.periodsAgo === 0);
    for (const slot of daySlots(past)) {
      const flow = incomeFromSlot(slot, current, todayDay, periodStart);
      if (flow) result.push(flow);
    }
  }
  return result.sort((a, b) => a.dayInPeriod - b.dayInPeriod);
}

function totalsByPeriod(list: FlowOccurrence[]): number[] {
  const totals = new Map<number, number>();
  for (const o of list) totals.set(o.periodsAgo, (totals.get(o.periodsAgo) ?? 0) + o.amount);
  return [...totals.values()];
}

/** Card payments made in 2 of the last 3 periods and not yet this period, at their median. */
export function inferCardPayments(occurrences: FlowOccurrence[], periodStart: Date): ExpectedFlow[] {
  const result: ExpectedFlow[] = [];
  for (const list of byKey(occurrences).values()) {
    if (list.some((o) => o.periodsAgo === 0)) continue;
    const past = list.filter((o) => o.periodsAgo >= 1 && o.periodsAgo <= PAST_PERIODS);
    if (distinctPeriods(past) < CARD_MIN_PERIODS) continue;
    const day = Math.round(median(past.map((o) => o.dayInPeriod)));
    const latest = past.reduce((a, b) => (b.date > a.date ? b : a));
    result.push({
      key: latest.key,
      name: latest.name,
      amount: median(totalsByPeriod(past)),
      dayInPeriod: day,
      expectedOn: addUTCDays(periodStart, day),
      status: "expected",
    });
  }
  return result.sort((a, b) => b.amount - a.amount);
}

/** The card a payment note names as a whole word: "Nu - Lila" → Nu, "Menu" → none. */
export function cardInNote<T extends { name: string }>(note: string | null, cards: T[]): T | null {
  const text = (note ?? "").toLowerCase();
  return cards.find((c) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(c.name.toLowerCase())}($|[^\\p{L}\\p{N}])`, "u").test(text)) ?? null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Card bills still to pay this period, per card (ADR-083). Occurrences are
 * keyed by card and include payments linked to installment slots, so turning
 * purchases into installments doesn't hide a bill already paid. A card paid
 * this period is done; otherwise its usual bill (as inferCardPayments) less
 * its slots still due, which Safe to spend already holds as installments.
 * A leftover within 2% of the bill is rounding between payments, not a bill.
 */
export function inferCardBills(occurrences: FlowOccurrence[], periodStart: Date, slotsDue: Map<string, number>): ExpectedFlow[] {
  return inferCardPayments(occurrences, periodStart)
    .map((f) => ({ usual: f.amount, flow: { ...f, amount: f.amount - (slotsDue.get(f.key) ?? 0) } }))
    .filter(({ usual, flow }) => flow.amount > SAME_AMOUNT_TOLERANCE * usual)
    .map(({ flow }) => flow);
}

function repeatsSameAmount(list: FlowOccurrence[]): boolean {
  const totals = totalsByPeriod(list);
  return totals.some((a, i) => totals.some((b, j) => j !== i && Math.abs(a - b) <= SAME_AMOUNT_TOLERANCE * Math.max(a, b)));
}

function suggestionFor(list: FlowOccurrence[]): InstallmentSuggestion | null {
  if (!list.some((o) => o.periodsAgo <= 1)) return null;
  const cuota = list.some((o) => /\bcuota\b/i.test(o.name));
  if (!cuota && !repeatsSameAmount(list)) return null;
  const payments = [...list].sort((a, b) => a.date.getTime() - b.date.getTime());
  const latest = payments[payments.length - 1];
  return {
    key: latest.key,
    name: latest.name,
    amount: latest.amount,
    reason: cuota ? "cuota" : "repeats",
    payments: payments.map((p) => ({ id: p.id, date: p.date, amount: p.amount })),
  };
}

/**
 * Card payments that look like an installment: the same amount (±2%) in two
 * periods, or "cuota" in the note. Only keys paid in this or the last period,
 * so finished plans aren't suggested; dismissed keys are skipped.
 */
export function suggestInstallments(occurrences: FlowOccurrence[], dismissed: Set<string>): InstallmentSuggestion[] {
  const result: InstallmentSuggestion[] = [];
  for (const [key, list] of byKey(occurrences)) {
    if (dismissed.has(key)) continue;
    const s = suggestionFor(list);
    if (s) result.push(s);
  }
  return result.sort((a, b) => b.amount - a.amount);
}
