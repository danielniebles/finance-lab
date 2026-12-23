// Declared income (ADR-069): derived occurrences, landing matches, the split
// of what landed, and the flows Safe to spend counts. Pure and client-safe.
//
// Calendar days: stored dates (firstDate, dueOn, transaction dates) are read
// as UTC calendar days (ADR-055); "today" is the caller's local day. Every
// day is compared as a UTC-midnight timestamp from dayValue / todayValue.

import { appToday } from "@/lib/financial-period-utils";
import type { ExpectedFlow } from "./safe-to-spend-flows";

export type IncomeKindValue = "SALARY" | "PRIMA" | "BONUS" | "OTHER";

export type ScheduleLike = {
  id: string;
  name: string;
  kind: IncomeKindValue;
  amount: number;
  firstDate: Date;
  cadenceMonths: number | null;
  endedOn: Date | null;
  walletId: string;
  /** The landing wallet's account: account entries there count as landings. */
  accountId: string;
};

export type ReceiptLike = {
  scheduleId: string;
  dueOn: Date;
  status: "RECEIVED" | "SKIPPED";
  amount: number | null;
};

/** A positive transaction into a wallet, or a positive account entry. */
export type IncomeSignal = {
  id: string;
  source: "transaction" | "entry";
  date: Date;
  amount: number;
  walletId: string | null;
  accountId: string | null;
};

export type OccurrenceStatus = "received" | "skipped" | "landed" | "expected" | "late";

export type IncomeOccurrence = {
  scheduleId: string;
  name: string;
  kind: IncomeKindValue;
  walletId: string;
  dueOn: Date;
  expected: number;
  status: OccurrenceStatus;
  /** What landed: the receipt's amount, or the match's while it's a suggestion. */
  actual: number | null;
  match: IncomeSignal | null;
  /** Days from today to dueOn (negative once past). */
  daysAway: number;
};

const DAY_MS = 86_400_000;
/** Days before its date a landing still matches: salaries land on time, primas and bonuses often early. */
export const MATCH_DAYS_BEFORE: Record<IncomeKindValue, number> = { SALARY: 5, PRIMA: 20, BONUS: 20, OTHER: 20 };
export const MATCH_DAYS_AFTER = 10;
/** "Mark received" is offered for expected occurrences up to this many days ahead. */
export const RECEIVE_AHEAD_DAYS = 31;
export const MATCH_MIN_SHARE = 0.5;
export const LATE_AFTER_DAYS = 3;

/** UTC calendar day of a stored date, as a UTC-midnight timestamp. */
export function dayValue(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Today's calendar day in APP_TIME_ZONE, as a UTC-midnight timestamp (ADR-081). */
export function todayValue(now: Date): number {
  return appToday(now).getTime();
}

/** Stored form of a calendar day: UTC noon (same day on server and browser). */
export function storedDay(value: number): Date {
  return new Date(value + DAY_MS / 2);
}

/** firstDate + n months, keeping the day and clamping to the month's last day. */
export function addMonthsClamped(first: Date, months: number): Date {
  const y = first.getUTCFullYear();
  const m = first.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return storedDay(Date.UTC(y, m, Math.min(first.getUTCDate(), lastDay)));
}

/** Occurrence days in [from, to) — UTC-midnight values — before endedOn. */
export function occurrenceDates(s: ScheduleLike, from: number, to: number): Date[] {
  const end = s.endedOn ? Math.min(to, dayValue(s.endedOn)) : to;
  const out: Date[] = [];
  if (!s.cadenceMonths || s.cadenceMonths < 1) {
    const v = dayValue(s.firstDate);
    return v >= from && v < end ? [storedDay(v)] : [];
  }
  for (let k = 0; ; k++) {
    const d = addMonthsClamped(s.firstDate, k * s.cadenceMonths);
    const v = dayValue(d);
    if (v >= end) break;
    if (v >= from) out.push(d);
  }
  return out;
}

function signalFits(s: ScheduleLike, due: number, sig: IncomeSignal): boolean {
  const v = dayValue(sig.date);
  if (v < due - MATCH_DAYS_BEFORE[s.kind] * DAY_MS || v > due + MATCH_DAYS_AFTER * DAY_MS) return false;
  if (sig.amount < s.amount * MATCH_MIN_SHARE) return false;
  return sig.source === "transaction" ? sig.walletId === s.walletId : sig.accountId === s.accountId;
}

/** The closest unused signal that could be this occurrence landing. */
export function findMatch(s: ScheduleLike, dueOn: Date, signals: IncomeSignal[], used: Set<string>): IncomeSignal | null {
  const due = dayValue(dueOn);
  let best: IncomeSignal | null = null;
  for (const sig of signals) {
    if (used.has(sig.id) || !signalFits(s, due, sig)) continue;
    if (!best || Math.abs(dayValue(sig.date) - due) < Math.abs(dayValue(best.date) - due)) best = sig;
  }
  return best;
}

function receiptKey(scheduleId: string, dueOn: Date): string {
  return `${scheduleId}:${dayValue(dueOn)}`;
}

function pendingStatus(match: IncomeSignal | null, daysAway: number): OccurrenceStatus {
  if (match) return "landed";
  return daysAway < -LATE_AFTER_DAYS ? "late" : "expected";
}

/**
 * Every occurrence in [from, to) with its status. A receipt decides it;
 * otherwise a matching signal makes it "landed" (a suggestion), else it is
 * expected, or late 3+ days after its day. A signal matches one occurrence.
 */
export function buildOccurrences(input: {
  schedules: ScheduleLike[];
  receipts: ReceiptLike[];
  signals: IncomeSignal[];
  from: number;
  to: number;
  today: number;
}): IncomeOccurrence[] {
  const receipts = new Map(input.receipts.map((r) => [receiptKey(r.scheduleId, r.dueOn), r]));
  const used = new Set<string>();
  const all = input.schedules
    .flatMap((s) => occurrenceDates(s, input.from, input.to).map((dueOn) => ({ s, dueOn })))
    .sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime());
  return all.map(({ s, dueOn }) => {
    const daysAway = Math.round((dayValue(dueOn) - input.today) / DAY_MS);
    const base = { scheduleId: s.id, name: s.name, kind: s.kind, walletId: s.walletId, dueOn, expected: s.amount, daysAway };
    const receipt = receipts.get(receiptKey(s.id, dueOn));
    if (receipt) {
      const status = receipt.status === "RECEIVED" ? "received" : "skipped";
      return { ...base, status, actual: receipt.amount, match: null };
    }
    const match = findMatch(s, dueOn, input.signals, used);
    if (match) used.add(match.id);
    return { ...base, status: pendingStatus(match, daysAway), actual: match?.amount ?? null, match };
  });
}

// ─── Split ───────────────────────────────────────────────────────────────────

/**
 * A split line: a share of the income, or a payment's fixed `amount` (ADR-092).
 * `cap` is what a goal still lacks: its share never goes over it (ADR-093).
 */
export type RuleLike = { percent: number; amount?: number | null; cap?: number | null };

/** Sum of the rule percentages, rounded to 2 decimals so 23.1 + 2.3 reads 25.4. */
export function rulesTotal(rules: RuleLike[]): number {
  return roundPercent(rules.reduce((s, r) => s + r.percent, 0));
}

/** Each line's part of `amount`, in percent: payments are measured against it. */
export function linePercents(amount: number, rules: RuleLike[]): number[] {
  const share = (fixed: number) => (amount > 0 ? Math.round((fixed / amount) * 1000) / 10 : 0);
  const capped = (r: RuleLike) => r.cap != null && (amount * r.percent) / 100 > r.cap;
  return rules.map((r) => {
    if (r.amount != null) return share(r.amount);
    return capped(r) ? share(r.cap as number) : r.percent;
  });
}

/** Percent of `amount` the split moves, payments included. */
export function movedPercent(amount: number, rules: RuleLike[]): number {
  return roundPercent(linePercents(amount, rules).reduce((s, p) => s + p, 0));
}

/** Percent of `amount` that no line moves. */
export function freePercent(amount: number, rules: RuleLike[]): number {
  return Math.max(0, roundPercent(100 - movedPercent(amount, rules)));
}

function roundPercent(p: number): number {
  return Math.round(p * 100) / 100;
}

/** A split line as the forms send it: `payment` lines carry a name, category and fixed amount. */
export type RuleDraft = {
  percent: number;
  target: string | null;
  payment?: { name: string; amount: number; categoryId: string | null } | null;
};

function paymentsError(payments: NonNullable<RuleDraft["payment"]>[]): string | null {
  if (payments.some((p) => !p.name.trim())) return "Give every payment a name.";
  if (payments.some((p) => !p.categoryId)) return "Pick a category for every payment.";
  if (payments.some((p) => !(p.amount > 0))) return "Every payment needs an amount.";
  return null;
}

function sharesError(shares: RuleDraft[]): string | null {
  if (shares.some((r) => !r.target)) return "Pick a vault or wallet for every line.";
  if (shares.some((r) => !(r.percent > 0))) return "Every line needs a percentage above 0.";
  if (new Set(shares.map((r) => r.target)).size !== shares.length) return "Each vault or wallet can appear once.";
  if (rulesTotal(shares) > 100) return "The split can't go over 100%.";
  return null;
}

/** null when the rules are valid for an income of `amount`; otherwise why not. */
export function rulesError(rules: RuleDraft[], amount: number): string | null {
  const payments = rules.flatMap((r) => (r.payment ? [r.payment] : []));
  const error = sharesError(rules.filter((r) => !r.payment)) ?? paymentsError(payments);
  if (error || payments.length === 0) return error;
  const { free } = splitAmounts(amount, rules.map((r) => ({ percent: r.percent, amount: r.payment?.amount })));
  return free < 0 ? "The split moves more than the income." : null;
}

/** Each line's pesos: a payment's fixed amount, else its share of `amount` in whole pesos. The free rest stays in the wallet. */
export function splitAmounts(amount: number, rules: RuleLike[]): { amounts: number[]; free: number } {
  const amounts = rules.map((r) => r.amount ?? Math.min(Math.round((amount * r.percent) / 100), Math.round(r.cap ?? Infinity)));
  return { amounts, free: amount - amounts.reduce((s, a) => s + a, 0) };
}

/** A recurring expense a vault funds: next due day (UTC-midnight value), cost, cadence. */
export type RecurringDue = { dueOn: number; amount: number; cadenceMonths: number };

export type VaultNeedLike = {
  goalType: "FIXED_DEADLINE" | "OPEN_ENDED" | "RECURRING";
  targetAmount: number | null;
  balance: number;
  remaining: number;
  /** RECURRING only: the expenses it funds. */
  dues?: RecurringDue[];
};

/**
 * The day the income lands again after its next arrival: the horizon its
 * split has to cover. Next occurrence on or after `today` (the first date
 * for one-offs), plus the cadence; one-offs look a year ahead.
 */
export function splitHorizon(firstDate: Date, cadenceMonths: number | null, today: number): number {
  const step = cadenceMonths && cadenceMonths > 0 ? cadenceMonths : 0;
  let next = firstDate;
  for (let k = 1; step > 0 && dayValue(next) < today; k++) next = addMonthsClamped(firstDate, k * step);
  return dayValue(addMonthsClamped(next, step || 12));
}

/** Cost of every due (repeats included, overdue too) before `until`, less the balance. */
export function recurringNeed(balance: number, dues: RecurringDue[], until: number): number {
  let cost = 0;
  for (const d of dues) {
    const first = storedDay(d.dueOn);
    for (let k = 0; ; k++) {
      const day = dayValue(addMonthsClamped(first, k * Math.max(1, d.cadenceMonths)));
      if (day >= until) break;
      cost += d.amount;
    }
  }
  return Math.max(0, Math.round(cost - balance));
}

/**
 * What a vault still needs, for sizing a split line: the gap to its target
 * (deadline, or open-ended with a target); for recurring vaults, what its
 * expenses cost until the income lands again (`until`), less the balance.
 * null when it has nothing to measure against.
 */
export function vaultNeed(v: VaultNeedLike, until: number): number | null {
  if (v.goalType === "RECURRING") return v.dues?.length ? recurringNeed(v.balance, v.dues, until) : null;
  if (v.goalType === "FIXED_DEADLINE") return Math.round(v.remaining);
  return v.targetAmount ? Math.max(0, Math.round(v.targetAmount - v.balance)) : null;
}

/**
 * The largest percentage of `amount` (2 decimals) that doesn't move more
 * than `need`, capped by what the other lines leave free. Rounding down keeps
 * the vault from getting more than it needs; it can fall short by under
 * 0.01% of the amount. null when it can't help.
 */
export function percentToCover(need: number, amount: number, othersPercent: number): number | null {
  const room = Math.max(0, 100 - othersPercent);
  if (!(need > 0) || !(amount > 0) || room === 0) return null;
  const exact = (need / amount) * 100;
  // Round first so float noise (e.g. 22.999999) doesn't floor a whole step down.
  return Math.min(room, Math.floor(Math.round(exact * 1e6) / 1e4) / 100);
}

// ─── Display ─────────────────────────────────────────────────────────────────

/** An expected occurrence close enough that it may have landed without being detected. */
export function canMarkReceived(o: IncomeOccurrence): boolean {
  return o.status === "expected" && o.daysAway <= RECEIVE_AHEAD_DAYS;
}

/**
 * What approving does to the income transaction (ADR-073): log one when
 * nothing was matched; update the matched one when the amount changed;
 * otherwise keep it. Account entries are never rewritten.
 */
export type LedgerEffect = { kind: "create" } | { kind: "update"; from: number } | { kind: "keep" };

export function ledgerEffect(match: Pick<IncomeSignal, "source" | "amount"> | null, landed: number): LedgerEffect {
  if (!match) return { kind: "create" };
  if (match.source === "transaction" && Math.round(match.amount) !== Math.round(landed)) return { kind: "update", from: match.amount };
  return { kind: "keep" };
}

/** Needs the user: landed with a split to approve, or late. An extra always has a plan: what's due next, then savings (ADR-093). */
export function needsAction(o: IncomeOccurrence, hasRules: boolean): boolean {
  return (o.status === "landed" && (hasRules || o.kind !== "SALARY")) || o.status === "late";
}

export function occurrenceLabel(o: IncomeOccurrence): string {
  switch (o.status) {
    case "received":
      return "Received";
    case "skipped":
      return "Skipped";
    case "landed":
      return "Landed";
    case "late":
      return `Late · ${-o.daysAway} ${-o.daysAway === 1 ? "day" : "days"}`;
    default:
      if (o.daysAway === 0) return "Today";
      return o.daysAway === 1 ? "Tomorrow" : `In ${o.daysAway} days`;
  }
}

export function cadenceLabel(months: number | null): string {
  if (!months) return "Once";
  if (months === 1) return "Every month";
  if (months === 12) return "Every year";
  return `Every ${months} months`;
}

export const KIND_LABELS: Record<IncomeKindValue, string> = {
  SALARY: "Salary",
  PRIMA: "Prima",
  BONUS: "Bonus",
  OTHER: "Other",
};

/** The income that needs the user on Home, if any. Expected ones are in Coming up. */
export function homeReminder(
  occurrences: IncomeOccurrence[],
  hasRules: (scheduleId: string) => boolean,
): IncomeOccurrence | null {
  return occurrences.find((o) => needsAction(o, hasRules(o.scheduleId))) ?? null;
}

/**
 * Safe to spend's expected income from declared occurrences (ADR-069): the
 * ones landing in a spending wallet, due this period, not received, skipped
 * or already landed. Late ones are returned as late (not counted).
 */
export function declaredExpectedIncome(occurrences: IncomeOccurrence[], spendingWalletIds: Set<string>, periodStart: Date): ExpectedFlow[] {
  return occurrences
    .filter((o) => spendingWalletIds.has(o.walletId) && (o.status === "expected" || o.status === "late"))
    .map((o) => {
      const expectedOn = new Date(o.dueOn.getUTCFullYear(), o.dueOn.getUTCMonth(), o.dueOn.getUTCDate());
      return {
        key: `${o.scheduleId}:${dayValue(o.dueOn)}`,
        name: o.name,
        amount: o.expected,
        dayInPeriod: Math.round((expectedOn.getTime() - periodStart.getTime()) / DAY_MS),
        expectedOn,
        status: o.status === "late" ? ("late" as const) : ("expected" as const),
        source: "declared" as const,
      };
    });
}

/**
 * "Coming in" rows: what is still pending — everything in the next month, and
 * beyond it only income that doesn't repeat monthly. Received and skipped
 * ones are in History (ADR-074).
 */
export function comingInRows(occurrences: IncomeOccurrence[], cadenceOf: (scheduleId: string) => number | null): IncomeOccurrence[] {
  return occurrences.filter(
    (o) => o.status !== "received" && o.status !== "skipped" && (o.daysAway <= 31 || o.status !== "expected" || cadenceOf(o.scheduleId) !== 1),
  );
}

// ─── History (ADR-074) ───────────────────────────────────────────────────────

export type SplitKind = "vault" | "wallet" | "payment";

/** What a split line does, as its small label. */
export const SPLIT_KIND_LABELS: Record<SplitKind, string> = { vault: "Vault", wallet: "Transfer", payment: "Payment" };

export type MoveLike = { kind: SplitKind; targetId: string; name: string; color: string | null; amount: number };
/** One line of what a received split moved; `parts` counts the entries it took (one per expense category). */
export type IncomeMove = MoveLike & { parts: number };

/** A split's moves, one line per vault or wallet, in the order first moved. */
export function groupMoves(moves: MoveLike[]): IncomeMove[] {
  const byTarget = new Map<string, IncomeMove>();
  for (const m of moves) {
    const key = `${m.kind}:${m.targetId}`;
    const line = byTarget.get(key);
    if (line) {
      line.amount += m.amount;
      line.parts += 1;
    } else byTarget.set(key, { ...m, parts: 1 });
  }
  return [...byTarget.values()];
}

/** What undoing a history row is called: its split, or just the receipt or skip. */
export function reopenLabel(status: "received" | "skipped", moves: number): string {
  if (status === "skipped") return "Undo skip";
  return moves > 0 ? "Undo split" : "Undo received";
}
