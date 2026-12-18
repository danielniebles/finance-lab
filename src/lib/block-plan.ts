// The Blocks view of Analysis (ADR-082): the period's plan and Flexible's
// next period. Pure and tested; the components only lay these out.
import { BLOCK_ORDER, type BlockTotals, type SpendingBlock } from "@/lib/spending-blocks";
import { financialMonthYear } from "@/lib/financial-period-utils";
import type { Tone } from "@/lib/status";
import type { CommitmentKind } from "@/lib/safe-to-spend-display";

// ─── This period's plan ───────────────────────────────────────────────────────

export type PlanSegmentKey = SpendingBlock | "OUTSIDE" | "LEFT";
export type PlanSegment = { key: PlanSegmentKey; amount: number; percent: number };

export type PeriodPlan = {
  income: number;
  /** Income minus everything spent so far. */
  incomeLeft: number;
  /** Income minus the whole budget: what the budget leaves to save. */
  planned: number;
  /** Budget not spent yet, block by block: overspend in one category eats what another in its block has left (0 once the period is closed). */
  stillBudgeted: number;
  /** incomeLeft minus stillBudgeted: what's saved if the rest of the budget is spent. */
  onTrack: number;
  /** planned − onTrack; ≤ 0 means at or above plan. */
  short: number;
  /** One bar for the whole income: each block's spend, spend outside the blocks, what's left. */
  segments: PlanSegment[];
};

export function periodPlan(input: {
  income: number;
  spent: number;
  budget: number;
  blocks: BlockTotals[];
  /** Categories with no block yet. */
  outside: { spent: number; budget: number };
  open: boolean;
}): PeriodPlan {
  const { income, spent, budget, blocks, outside, open } = input;
  const incomeLeft = income - spent;
  const planned = income - budget;
  const left = blocks.reduce((s, b) => s + b.left, 0) + Math.max(outside.budget - outside.spent, 0);
  const stillBudgeted = open ? left : 0;
  const outsideSpent = outside.spent;
  const onTrack = incomeLeft - stillBudgeted;
  const whole = Math.max(income, spent, 1);
  const parts: { key: PlanSegmentKey; amount: number }[] = [
    ...BLOCK_ORDER.map((b) => ({ key: b, amount: blocks.find((t) => t.block === b)?.spent ?? 0 })),
    { key: "OUTSIDE", amount: outsideSpent },
    { key: "LEFT", amount: Math.max(incomeLeft, 0) },
  ];
  const segments = parts.filter((p) => p.amount > 0).map((p) => ({ ...p, percent: (p.amount / whole) * 100 }));
  return { income, incomeLeft, planned, stillBudgeted, onTrack, short: planned - onTrack, segments };
}

/** The plan chip: saving at least the plan, saving less, or spending past the income. */
export type PlanVerdictKind = "on-plan" | "short" | "negative" | "keep-plan" | "past-plan";

/**
 * The hero's chip. While the period runs and Safe to spend is known (ADR-083),
 * it answers what Safe to spend answers: when it's less than what's still
 * budgeted, spending it all would miss the plan, so the chip says how much
 * keeps the plan ("keep-plan"), or that the plan is already missed ("past-plan").
 */
export function planVerdict(
  plan: Pick<PeriodPlan, "onTrack" | "short" | "stillBudgeted">,
  safe: number | null = null,
): { kind: PlanVerdictKind; tone: Tone } {
  if (safe !== null && safe < 0) return { kind: "past-plan", tone: "danger" };
  if (safe !== null && safe < plan.stillBudgeted) return { kind: "keep-plan", tone: "caution" };
  if (plan.onTrack < 0) return { kind: "negative", tone: "danger" };
  if (plan.short > 0) return { kind: "short", tone: "caution" };
  return { kind: "on-plan", tone: "positive" };
}

// ─── Flexible · next period ───────────────────────────────────────────────────

export type NextSlot = {
  description: string;
  amount: number;
  /** A debtor's installment: paid with their money, not from Flexible. */
  forDebtor: boolean;
  /** Months between the next period and this installment's last slot (0 = it ends then). */
  slotsAfter: number;
};

export type FlexibleNext = {
  committed: number;
  running: number;
  budget: number;
  free: number;
  percent: number;
  /** Own installments whose last slot falls within ENDING_WINDOW periods: what they free each month. */
  ending: { names: string[]; monthly: number };
};

export const ENDING_WINDOW = 3;

export function flexibleNext(slots: NextSlot[], flexibleBudget: number): FlexibleNext {
  const own = slots.filter((s) => !s.forDebtor);
  const committed = own.reduce((s, x) => s + x.amount, 0);
  const ending = own.filter((s) => s.slotsAfter < ENDING_WINDOW).sort((a, b) => b.amount - a.amount);
  return {
    committed,
    running: own.length,
    budget: flexibleBudget,
    free: flexibleBudget - committed,
    percent: flexibleBudget > 0 ? (committed / flexibleBudget) * 100 : 0,
    ending: { names: ending.map((s) => s.description), monthly: ending.reduce((s, x) => s + x.amount, 0) },
  };
}

// ─── Card cut-off: where a purchase today lands ───────────────────────────────

function utcDate(year: number, monthIndex: number, day: number): Date {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(day, last)));
}

/**
 * A card purchase made `today` goes on the statement that closes next
 * (`closingDay`, today included) and is paid on the first `dueDay` after that
 * closing; the financial period of that payment is where it lands.
 */
export function cardLandsIn(
  today: Date,
  closingDay: number,
  dueDay: number,
  startDay: number,
): { month: number; year: number; closesToday: boolean; closed: boolean } {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const thisClosing = utcDate(y, m, closingDay);
  const closed = today.getTime() > thisClosing.getTime();
  const closing = closed ? utcDate(y, m + 1, closingDay) : thisClosing;
  const due = dueDay > closingDay
    ? utcDate(closing.getUTCFullYear(), closing.getUTCMonth(), dueDay)
    : utcDate(closing.getUTCFullYear(), closing.getUTCMonth() + 1, dueDay);
  return { ...financialMonthYear(due, startDay), closesToday: today.getTime() === thisClosing.getTime(), closed };
}

export type CardLanding = { name: string; day: number; state: "open" | "today" | "closed"; month: number };

/** Each card's closing day and the period (month) a purchase made today lands in. */
export function cardLandings(cards: { name: string; closingDay: number; dueDay: number }[], today: Date, startDay: number): CardLanding[] {
  return cards.map((c) => {
    const l = cardLandsIn(today, c.closingDay, c.dueDay, startDay);
    const state = l.closesToday ? "today" : l.closed ? "closed" : "open";
    return { name: c.name, day: c.closingDay, state, month: l.month };
  });
}

// ─── Safe to spend, checked against the plan (ADR-083) ────────────────────────

export type PlanCheckStep = { key: CommitmentKind | "opening" | "other"; names: string[]; amount: number };

/** What "Left in budget" is made of: Flexible left, overspend by block, and the rest. */
export type PlanPart = { key: "flexible" | "essentials" | "fixed" | "rest"; names: string[]; amount: number };

export type PlanCheck = {
  /** Total budget − total spent: Categories' "Left in budget". */
  left: number;
  /** Flexible left first; zero parts dropped; they add up to left. */
  parts: PlanPart[];
  /** Signed steps from left to safe; "other" makes them add up exactly. */
  steps: PlanCheckStep[];
  safe: number;
};

/**
 * One cascade from the plan to the wallet: what's left in budget, minus what
 * Safe to spend still holds for this period (the planned saving is already in
 * the budget, so it isn't a step), plus the balance the period opened with.
 * Whatever is left (other wallets, income vs plan, timing) is "other".
 */
export function planCheck(input: {
  left: number;
  flexibleLeft: number;
  essentialsOver: { names: string[]; amount: number };
  fixedOver: { names: string[]; amount: number };
  safe: number;
  groups: { kind: CommitmentKind; total: number; names: string[] }[];
  opening: number;
}): PlanCheck {
  const held: PlanCheckStep[] = input.groups
    .filter((g) => g.kind !== "savings" && g.total > 0)
    .map((g) => ({ key: g.kind, names: g.names, amount: -g.total }));
  const known = [...held, ...(Math.round(input.opening) === 0 ? [] : [{ key: "opening" as const, names: [], amount: input.opening }])];
  const other = input.safe - input.left - known.reduce((s, r) => s + r.amount, 0);
  const steps = Math.round(other) === 0 ? known : [...known, { key: "other" as const, names: [], amount: other }];
  const over: PlanPart[] = [
    { key: "essentials", names: input.essentialsOver.names, amount: -input.essentialsOver.amount },
    { key: "fixed", names: input.fixedOver.names, amount: -input.fixedOver.amount },
  ];
  const rest = input.left - input.flexibleLeft - over.reduce((s, p) => s + p.amount, 0);
  const parts: PlanPart[] = [
    { key: "flexible", names: [], amount: input.flexibleLeft },
    ...[...over, { key: "rest" as const, names: [], amount: rest }].filter((p) => Math.round(p.amount) !== 0),
  ];
  return { left: input.left, parts, steps, safe: input.safe };
}
