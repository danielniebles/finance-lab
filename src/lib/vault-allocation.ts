// How a sinking-fund vault's money is shared between the recurring expenses
// it funds (ADR-072, replacing ADR-070's pure waterfall). Pure and client-safe.
//
// Each expense has an envelope: the sum of its earmarks (VaultEarmark rows,
// written with every vault entry). A deposit fills each expense's monthly
// ask side by side, so the envelopes grow together; a payment comes out of
// the paid expense's envelope first. Money without an earmark (deposits made
// before envelopes, or anything above every need) is unassigned, and covers
// expenses in coverage order until something spends it.

import { financialMonthYear } from "./financial-period-utils";
import { monthsUntilDue } from "./recurring-utils";

export type CoverageItem = {
  id: string;
  name: string;
  estimatedAmount: number;
  nextDueDate: Date;
  vaultPriority: number | null;
};

/** An expense with its envelope in one vault. */
export type EnvelopeItem = CoverageItem & {
  /** Sum of its earmarks in this vault. */
  earmarked: number;
  /** Earmarks put in this financial month (deposits only). */
  receivedThisMonth: number;
};

export type Period = { month: number; year: number; startDay?: number };

const EPS = 0.5;

/** Coverage order: manual priority first, then soonest due, then id (stable). */
export function compareCoverage(a: CoverageItem, b: CoverageItem): number {
  const pa = a.vaultPriority ?? Number.POSITIVE_INFINITY;
  const pb = b.vaultPriority ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa - pb;
  const da = new Date(a.nextDueDate).getTime();
  const db = new Date(b.nextDueDate).getTime();
  if (da !== db) return da - db;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** An expense's envelope totals in one vault, from its earmarks there. */
export function envelopeTotals(
  earmarks: { amount: number; date: Date }[],
  period: Period,
): { earmarked: number; receivedThisMonth: number } {
  let earmarked = 0;
  let receivedThisMonth = 0;
  for (const e of earmarks) {
    earmarked += e.amount;
    const { month, year } = financialMonthYear(new Date(e.date), period.startDay ?? 1);
    if (e.amount > 0 && month === period.month && year === period.year) receivedThisMonth += e.amount;
  }
  return { earmarked, receivedThisMonth };
}

// ─── Reading ──────────────────────────────────────────────────────────────────

export type Envelope<T> = T & {
  /** Its own envelope, within [0, estimated] and what the balance can back. */
  own: number;
  /** `own` plus the unassigned money that reaches it in coverage order. */
  covered: number;
};

/**
 * Reads a vault: each expense's own envelope (capped at its amount; above
 * that it is unassigned), trimmed from the last in coverage order if the
 * balance can't back every envelope, then unassigned money filling the rest
 * in coverage order. `unassigned` is the balance outside every envelope.
 */
export function readEnvelopes<T extends EnvelopeItem>(
  balance: number,
  items: T[],
): { lines: Envelope<T>[]; unassigned: number } {
  const ordered = [...items].sort(compareCoverage);
  const own = ordered.map((i) => Math.min(Math.max(0, i.earmarked), Math.max(0, i.estimatedAmount)));
  let excess = own.reduce((s, v) => s + v, 0) - Math.max(0, balance);
  for (let k = own.length - 1; k >= 0 && excess > 0; k--) {
    const cut = Math.min(own[k], excess);
    own[k] -= cut;
    excess -= cut;
  }
  const unassigned = Math.max(0, balance - own.reduce((s, v) => s + v, 0));
  let left = unassigned;
  const lines = ordered.map((item, k) => {
    const fill = Math.min(left, Math.max(0, item.estimatedAmount - own[k]));
    left -= fill;
    return { ...item, own: own[k], covered: own[k] + fill };
  });
  return { lines, unassigned };
}

// ─── Monthly ask ──────────────────────────────────────────────────────────────

export type CoverageLine<T> = Envelope<T> & {
  /** This month's ask: what it lacked at the start of the month, spread to its due date. */
  setAside: number;
  /** What's left of the ask after this month's deposits. */
  stillNeeded: number;
};

/**
 * A sinking fund's month, per expense. Each ask is worked out from the
 * envelope at the start of the month (today's coverage minus this month's
 * deposits into it), so depositing it doesn't move the target.
 */
export function vaultCoverage<T extends EnvelopeItem>(
  balance: number,
  items: T[],
  period: Period,
): { lines: CoverageLine<T>[]; stillNeeded: number; unassigned: number } {
  const read = readEnvelopes(balance, items);
  const lines = read.lines.map((line) => {
    const atStart = Math.max(0, line.covered - line.receivedThisMonth);
    const months = monthsUntilDue(new Date(line.nextDueDate), period.month, period.year, period.startDay);
    const setAside = Math.max(0, line.estimatedAmount - atStart) / months;
    return { ...line, setAside, stillNeeded: Math.max(0, setAside - line.receivedThisMonth) };
  });
  const stillNeeded = lines.reduce((s, l) => s + l.stillNeeded, 0);
  return { lines, stillNeeded, unassigned: read.unassigned };
}

// ─── Writing ──────────────────────────────────────────────────────────────────

type SplitLine = Pick<CoverageLine<EnvelopeItem>, "id" | "estimatedAmount" | "own" | "stillNeeded">;

/**
 * Where a deposit goes: first what each expense still needs this month, side
 * by side (pro rata when the deposit is short); then the rest in coverage
 * order, each up to its amount; anything beyond that stays unassigned.
 * `lines` must be in coverage order (as `vaultCoverage` returns them).
 */
export function splitDeposit(amount: number, lines: SplitLine[]): { byExpense: Map<string, number>; unassigned: number } {
  const room = lines.map((l) => Math.max(0, l.estimatedAmount - l.own));
  const pending = lines.map((l, k) => Math.min(l.stillNeeded, room[k]));
  const pendingTotal = pending.reduce((s, v) => s + v, 0);
  const share = pendingTotal > 0 ? Math.min(1, amount / pendingTotal) : 0;
  const given = pending.map((p) => p * share);
  let left = amount - given.reduce((s, v) => s + v, 0);
  lines.forEach((_, k) => {
    const extra = Math.min(left, room[k] - given[k]);
    given[k] += extra;
    left -= extra;
  });
  const byExpense = new Map<string, number>();
  lines.forEach((l, k) => {
    if (given[k] > 0) byExpense.set(l.id, given[k]);
  });
  return { byExpense, unassigned: Math.max(0, left) };
}

/**
 * Which envelopes a withdrawal empties (positive amounts taken): the paid
 * expense's own first, then unassigned money, then the other envelopes from
 * the last in coverage order. `payingId` null = a plain withdrawal.
 */
export function splitWithdrawal(
  amount: number,
  read: { lines: Envelope<CoverageItem>[]; unassigned: number },
  payingId: string | null,
): Map<string, number> {
  const taken = new Map<string, number>();
  let left = amount;
  const take = (id: string, available: number) => {
    const cut = Math.min(left, available);
    if (cut > 0) taken.set(id, (taken.get(id) ?? 0) + cut);
    left -= cut;
  };
  const paying = read.lines.find((l) => l.id === payingId);
  if (paying) take(paying.id, paying.own);
  left -= Math.min(left, read.unassigned);
  for (const line of [...read.lines].reverse()) {
    if (left <= 0) break;
    if (line.id !== payingId) take(line.id, line.own);
  }
  return taken;
}

export type Shortfall = { id: string; name: string; dueDate: Date; lost: number };

/**
 * Other expenses that lose coverage if `amount` is taken out of the vault to
 * pay `payingId`. Empty when the amount fits within that expense's coverage.
 */
export function shortfallsAfterPaying<T extends EnvelopeItem>(
  balance: number,
  items: T[],
  payingId: string,
  amount: number,
): Shortfall[] {
  const before = readEnvelopes(balance, items);
  const taken = splitWithdrawal(amount, before, payingId);
  const others = items
    .filter((i) => i.id !== payingId)
    .map((i) => ({ ...i, earmarked: i.earmarked - (taken.get(i.id) ?? 0) }));
  const covered = new Map(before.lines.map((l) => [l.id, l.covered]));
  return readEnvelopes(balance - amount, others)
    .lines.map((l) => ({ id: l.id, name: l.name, dueDate: l.nextDueDate, lost: (covered.get(l.id) ?? 0) - l.covered }))
    .filter((s) => s.lost > EPS);
}

export type FundingChunk = {
  categoryId: string | null;
  amount: number;
  /** The envelopes this chunk fills (its earmarks). */
  earmarks: { id: string; amount: number }[];
};

/**
 * A deposit split per category, for recording it as spending (ADR-070):
 * each expense's part under its category, and whatever fills no categorized
 * expense under `fallbackCategoryId`. Chunks are largest first; a null
 * category means the caller has nothing to record it under.
 */
export function fundingChunks(
  amount: number,
  lines: (SplitLine & { appCategoryId: string | null })[],
  fallbackCategoryId: string | null,
): FundingChunk[] {
  const { byExpense } = splitDeposit(amount, lines);
  const chunks = new Map<string | null, FundingChunk>();
  const add = (categoryId: string | null, value: number, earmark?: { id: string; amount: number }) => {
    const chunk = chunks.get(categoryId) ?? { categoryId, amount: 0, earmarks: [] };
    chunk.amount += value;
    if (earmark) chunk.earmarks.push(earmark);
    chunks.set(categoryId, chunk);
  };
  for (const line of lines) {
    const value = byExpense.get(line.id);
    if (value) add(line.appCategoryId ?? fallbackCategoryId, value, { id: line.id, amount: value });
  }
  const rest = amount - [...byExpense.values()].reduce((s, v) => s + v, 0);
  if (rest > EPS) add(fallbackCategoryId, rest);
  return [...chunks.values()].sort((a, b) => b.amount - a.amount);
}

/**
 * New priorities for a vault's expenses after moving `id` one step up or
 * down the current coverage order. Returns every expense's new value
 * (0-based), so the order is explicit from then on.
 */
export function reprioritize(items: CoverageItem[], id: string, direction: "up" | "down"): Map<string, number> {
  const ordered = [...items].sort(compareCoverage).map((i) => i.id);
  const at = ordered.indexOf(id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (at >= 0 && to >= 0 && to < ordered.length) [ordered[at], ordered[to]] = [ordered[to], ordered[at]];
  return new Map(ordered.map((itemId, index) => [itemId, index]));
}
