// Yearly costs (ADR-092): expenses that come back once or twice a year (the
// car tax, a tax return, what's paid from each prima). Found by their note in
// the history, then planned: an envelope in a vault, or a payment line in the
// prima's split. Pure and client-safe; the query layer feeds it rows.

const DAY_MS = 86_400_000;
const MONTH_DAYS = 30.44;
/** Years of history read: enough to see a cost that skipped one. */
export const YEARLY_WINDOW_MONTHS = 48;
/** Rows this close are one cost, paid in parts or from two wallets. */
const SAME_COST_DAYS = 21;
/** Months a gap can fall from a whole number of cycles. */
const SLACK: Record<6 | 12, number> = { 6: 1.5, 12: 1.7 };
/** Longest gap that still repeats: one year skipped. */
const MAX_GAP_MONTHS = 24;
/** Times needed: twice a year has to show a third time, or two unrelated notes would do. */
const MIN_TIMES: Record<6 | 12, number> = { 6: 3, 12: 2 };
/** Not seen for this many cycles: it stopped. */
const STALE_CYCLES = 1.5;
export const YEARLY_MIN_AMOUNT = 150_000;
/** An expense already in a vault is the same cost when due this close, in the same category. */
const PLANNED_NEAR_DAYS = 45;
/** Essentials bought in this many of the last 12 months are everyday shopping. */
const EVERYDAY_MONTHS = 10;

/** Dismissals share PeriodicPurchaseDismissal with ADR-084, under this prefix. */
export const YEARLY_KEY_PREFIX = "yearly:";
/** Where a cost goes when no vault already holds its category. */
export const YEARLY_VAULT = "Yearly costs";

export type CostRow = { date: Date; /** Always positive. */ amount: number; categoryId: string; category: string; /** Spending block (ADR-082). */ block?: string | null; note: string | null };

export type YearlyCost = {
  key: string;
  name: string;
  categoryId: string;
  category: string;
  amount: number;
  everyMonths: 6 | 12;
  times: number;
  lastOn: Date;
  nextOn: Date;
};

/** Lowercase, no accents, punctuation or numbers, plurals cut: "Impuestos Carro" = "Impuesto carro". */
export function costKey(note: string | null): string {
  return (note ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w))
    .join(" ");
}

type Cost = { date: Date; amount: number };

function costsOf(rows: CostRow[]): Cost[] {
  const costs: Cost[] = [];
  for (const r of rows) {
    const last = costs[costs.length - 1];
    if (last && r.date.getTime() - last.date.getTime() <= SAME_COST_DAYS * DAY_MS) last.amount += r.amount;
    else costs.push({ date: r.date, amount: r.amount });
  }
  return costs;
}

function monthsBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / DAY_MS / MONTH_DAYS;
}

/** The gap is a whole number of cycles, up to MAX_GAP_MONTHS. */
function fits(gap: number, cycle: 6 | 12): boolean {
  const months = Math.round(gap / cycle) * cycle;
  return months >= cycle && months <= MAX_GAP_MONTHS && Math.abs(gap - months) <= SLACK[cycle];
}

/** 12 when every gap is about a year (or two), 6 when they're about half years, else null. */
function cadenceOf(costs: Cost[]): 6 | 12 | null {
  const gaps = costs.slice(1).map((c, i) => monthsBetween(costs[i].date, c.date));
  const cycle = ([12, 6] as const).find((c) => gaps.every((g) => fits(g, c)));
  return cycle && costs.length >= MIN_TIMES[cycle] ? cycle : null;
}

/** `date` moved on by whole cycles until it isn't past. Clamped to the month's last day, at UTC noon. */
function nextAfter(date: Date, everyMonths: number, today: Date): Date {
  for (let k = 1; ; k++) {
    const y = date.getUTCFullYear();
    const m = date.getUTCMonth() + k * everyMonths;
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const next = new Date(Date.UTC(y, m, Math.min(date.getUTCDate(), lastDay), 12));
    if (next >= today) return next;
  }
}

/** What it costs now: the average of the last year's payments, whole pesos. */
function currentAmount(costs: Cost[]): number {
  const last = costs[costs.length - 1];
  const recent = costs.filter((c) => monthsBetween(c.date, last.date) < 11);
  return Math.round(recent.reduce((s, c) => s + c.amount, 0) / recent.length);
}

function yearlyCost(key: string, rows: CostRow[], today: Date): YearlyCost | null {
  const costs = costsOf(rows);
  const everyMonths = cadenceOf(costs);
  if (!everyMonths) return null;
  const last = costs[costs.length - 1];
  if (monthsBetween(last.date, today) > STALE_CYCLES * 12) return null;
  const amount = currentAmount(costs);
  if (amount < YEARLY_MIN_AMOUNT) return null;
  const latest = rows[rows.length - 1];
  return {
    key: `${YEARLY_KEY_PREFIX}${key}`,
    name: (latest.note ?? "").trim().split("\n")[0],
    categoryId: latest.categoryId,
    category: latest.category,
    amount,
    everyMonths,
    times: costs.length,
    lastOn: last.date,
    nextOn: nextAfter(last.date, everyMonths, today),
  };
}

/**
 * Essentials bought almost every month (Supermarket, Pets): a note that shows
 * up twice a year there is everyday shopping, not a yearly cost. Car is an
 * Essential too, but it's paid now and then, so its tax still counts.
 */
function everydayEssentials(rows: CostRow[], today: Date): Set<string> {
  const months = new Map<string, Set<number>>();
  for (const r of rows) {
    const ago = Math.floor(monthsBetween(r.date, today));
    if (r.block !== "ESSENTIAL" || ago < 0 || ago >= 12) continue;
    months.set(r.categoryId, (months.get(r.categoryId) ?? new Set()).add(ago));
  }
  return new Set([...months].filter(([, seen]) => seen.size >= EVERYDAY_MONTHS).map(([id]) => id));
}

/** Costs that come back every year or half year and haven't stopped, biggest first. */
export function detectYearlyCosts(rows: CostRow[], today: Date): YearlyCost[] {
  const everyday = everydayEssentials(rows, today);
  const groups = new Map<string, CostRow[]>();
  for (const r of [...rows].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const key = costKey(r.note);
    if (key && !everyday.has(r.categoryId)) groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups]
    .flatMap(([key, group]) => yearlyCost(key, group, today) ?? [])
    .sort((a, b) => b.amount - a.amount);
}

export type PlannedExpense = { name: string; categoryId: string | null; nextDueDate: Date };

/** Already in a vault or a split: same name, or the same category due around the same day. */
export function isPlanned(cost: YearlyCost, expenses: PlannedExpense[], payments: string[]): boolean {
  const key = cost.key.slice(YEARLY_KEY_PREFIX.length);
  if (payments.some((name) => costKey(name) === key)) return true;
  return expenses.some((e) => {
    if (costKey(e.name) === key) return true;
    const apart = Math.abs(e.nextDueDate.getTime() - cost.nextOn.getTime()) / DAY_MS;
    return e.categoryId === cost.categoryId && apart <= PLANNED_NEAR_DAYS;
  });
}
