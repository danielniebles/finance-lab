// What Home asks of the user (ADR-092, ADR-093): the short to-do list, and
// what the next 30 days bring. Each to-do leaves the page once it's done.
// Pure and client-safe.

import { candidatesSummary } from "@/lib/cost-plan-display";
import type { CostCandidate } from "@/lib/cost-candidates";
import type { DatedCost } from "@/lib/cost-plan";
import { MONTH_NAMES } from "@/lib/format";
import type { UnpaidBill } from "@/lib/home-insights";
import type { IncomeOccurrence } from "@/lib/income-display";
import type { IncomePlan } from "@/lib/queries/income";
import type { DueThisMonth } from "@/lib/queries/installments";
import type { RecurringExpenseRow } from "@/lib/queries/recurring";
import type { VaultObligationItem } from "@/lib/queries/vaults";
import { shortDayLabel } from "@/lib/safe-to-spend-display";

const DAY_MS = 86_400_000;

/** A line of text where numbers are pesos. */
export type DetailPart = string | number;

// ─── To do ───────────────────────────────────────────────────────────────────

export type HomeTodo = {
  key: string;
  title: string;
  detail: DetailPart[];
  action:
    | { kind: "pay-bills" }
    | { kind: "pay-recurring"; expenseId: string }
    | { kind: "review-budget" }
    | { kind: "plan-costs" }
    | { kind: "link"; href: string; label: string };
};

/** An essential whose usual month is above its budget, with its last months. */
export type BudgetGap = { categoryId: string; name: string; usual: number; budget: number; months: { label: string; spent: number }[] };

/** Recurring costs show up this many days before they're due. */
export const DUE_SOON_DAYS = 14;
const MAX_NAMES = 2;
/** Usual spending this far above the budget means the budget is wrong, not the month. */
const BUDGET_GAP_SHARE = 1.1;
/** Below this a vault isn't behind: percentages leave a few hundred pesos of rounding. */
const MIN_ASK = 1_000;

/** Dismissal key of "Keep it" for a budget: it's asked again only once the budget changes. */
export function budgetKeptKey(categoryId: string, budget: number): string {
  return `budget:${categoryId}:${Math.round(budget)}`;
}

function names(all: string[]): string {
  const rest = all.length - MAX_NAMES;
  return rest > 0 ? `${all.slice(0, MAX_NAMES).join(", ")} +${rest}` : all.join(", ");
}

function installmentsTodo(due: DueThisMonth[]): HomeTodo[] {
  const unpaid = due.filter((d) => d.payment === null);
  if (unpaid.length === 0) return [];
  return [
    {
      key: "installments",
      title: `Pay ${unpaid.length} ${unpaid.length === 1 ? "installment" : "installments"}`,
      detail: [`${names(unpaid.map((d) => d.installment.description))} · `, unpaid.reduce((s, d) => s + d.amount, 0)],
      action: { kind: "link", href: "/installments", label: "Pay" },
    },
  ];
}

function billsTodo(bills: UnpaidBill[]): HomeTodo[] {
  if (bills.length === 0) return [];
  return [
    {
      key: "bills",
      title: `Pay ${bills.length} ${bills.length === 1 ? "bill" : "bills"}`,
      detail: [`${names(bills.map((b) => b.name))} · `, bills.reduce((s, b) => s + b.amount, 0)],
      action: { kind: "pay-bills" },
    },
  ];
}

const FUND = { kind: "link", href: "/vaults", label: "Fund it" } as const;

function shortfall(r: RecurringExpenseRow): number {
  return r.fundingVaultId ? r.estimatedAmount - r.covered : 0;
}

function recurringTodo(r: RecurringExpenseRow): HomeTodo {
  const due = `due ${shortDayLabel(r.nextDueDate)}`;
  const short = shortfall(r);
  if (short >= 1) {
    return { key: `fund-${r.id}`, title: `Fund ${r.name}`, detail: [`${r.fundingVaultName} vault, ${due} · `, short, " short"], action: FUND };
  }
  return {
    key: `pay-${r.id}`,
    title: `Pay ${r.name}`,
    detail: [`${r.fundingVaultId ? `Covered in ${r.fundingVaultName}, ${due}` : due} · `, r.estimatedAmount],
    action: { kind: "pay-recurring", expenseId: r.id },
  };
}

function behindTodo(v: VaultObligationItem): HomeTodo {
  return { key: `behind-${v.id}`, title: `Fund ${v.name}`, detail: ["Behind this month · ", v.monthlyNeeded, " short"], action: FUND };
}

function budgetTodo(gap: BudgetGap): HomeTodo {
  return {
    key: `budget-${gap.categoryId}`,
    title: `${gap.name} runs over its budget`,
    detail: ["Budget ", gap.budget, ", usual month ", gap.usual],
    action: { kind: "review-budget" },
  };
}

function planTodo(toPlan: Pick<CostCandidate, "name" | "everyMonths">[]): HomeTodo {
  return {
    key: "plan-costs",
    title: `Plan ${toPlan.length} ${toPlan.length === 1 ? "cost that comes" : "costs that come"} back`,
    detail: [candidatesSummary(toPlan)],
    action: { kind: "plan-costs" },
  };
}

export type HomeTodoInput = {
  installments: DueThisMonth[];
  bills: UnpaidBill[];
  recurring: RecurringExpenseRow[];
  vaults: VaultObligationItem[];
  /** Vaults a split still to land this month will fund: not behind yet. */
  fundedSoon: Set<string>;
  /** Costs the "Left over" card covers in full: funding them is already one tap away. */
  coveredByLeftover: Set<string>;
  budgetGap: BudgetGap | null;
  toPlan: Pick<CostCandidate, "name" | "everyMonths">[];
  /** Today as a UTC day. */
  today: Date;
};

/** The to-do list, in the order money is needed. Empty when nothing needs the user. */
export function homeTodos(input: HomeTodoInput): HomeTodo[] {
  const horizon = input.today.getTime() + DUE_SOON_DAYS * DAY_MS;
  const due = input.recurring.filter((r) => r.nextDueDate.getTime() <= horizon);
  const listed = new Set(due.map((r) => r.fundingVaultId));
  const behind = input.vaults.filter((v) => v.monthlyNeeded >= MIN_ASK && !listed.has(v.id) && !input.fundedSoon.has(v.id));
  return [
    ...installmentsTodo(input.installments),
    ...billsTodo(input.bills),
    ...due.filter((r) => shortfall(r) < 1 || !input.coveredByLeftover.has(r.id)).map(recurringTodo),
    ...behind.map(behindTodo),
    ...(input.budgetGap ? [budgetTodo(input.budgetGap)] : []),
    ...(input.toPlan.length > 0 ? [planTodo(input.toPlan)] : []),
  ];
}

/** Vaults in the split of an income still to land before `end`. */
export function vaultsFundedSoon(plan: Pick<IncomePlan, "schedules" | "occurrences">, end: Date): Set<string> {
  const pending = new Set(
    plan.occurrences.filter((o) => (o.status === "expected" || o.status === "landed") && o.dueOn < end).map((o) => o.scheduleId),
  );
  return new Set(plan.schedules.filter((s) => pending.has(s.id)).flatMap((s) => s.rules.flatMap((r) => r.vaultId ?? [])));
}

export type EssentialMonths = { id: string; name: string; budget: number; months: (number | null)[] };

/** The essential furthest over its budget in a usual (median) month; null when none is by over 10%. */
export function biggestBudgetGap(rows: EssentialMonths[], labels: string[], kept: Set<string>): BudgetGap | null {
  const gaps = rows.flatMap((r) => {
    const months = r.months.flatMap((spent, i) => (spent === null ? [] : [{ label: labels[i] ?? "", spent }]));
    const sorted = months.map((m) => m.spent).sort((a, b) => a - b);
    if (r.budget <= 0 || sorted.length < 3 || kept.has(budgetKeptKey(r.id, r.budget))) return [];
    const mid = Math.floor(sorted.length / 2);
    const usual = Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
    return usual > r.budget * BUDGET_GAP_SHARE ? [{ categoryId: r.id, name: r.name, usual, budget: r.budget, months }] : [];
  });
  return gaps.sort((a, b) => b.usual - b.budget - (a.usual - a.budget))[0] ?? null;
}

// ─── Coming up ───────────────────────────────────────────────────────────────

export const COMING_UP_DAYS = 30;

export type ComingUpItem = {
  key: string;
  date: Date;
  title: string;
  detail: DetailPart[];
  /** Drawn as a caution after the detail: pesos the vault is short. */
  short: number;
  /** Positive comes in, negative goes out. */
  amount: number;
};

/** The next financial month opening: what it asks for on day one. */
export type NextMonthStart = { month: number; startsOn: Date; bills: number[]; installments: number[] };

function count(n: number, one: string): string {
  return `${n} ${n === 1 ? one : `${one}s`}`;
}

function monthStartItem(next: NextMonthStart): ComingUpItem[] {
  const parts = [...(next.bills.length > 0 ? [count(next.bills.length, "bill")] : []), ...(next.installments.length > 0 ? [count(next.installments.length, "installment")] : [])];
  if (parts.length === 0) return [];
  const total = [...next.bills, ...next.installments].reduce((s, a) => s + a, 0);
  return [{ key: "month", date: next.startsOn, title: `${MONTH_NAMES[next.month - 1]} starts`, detail: [`${parts.join(" and ")} to pay`], short: 0, amount: -total }];
}

function costDetail({ cost, covered }: DatedCost): Pick<ComingUpItem, "detail" | "short"> {
  if (!cost.vaultId) return { detail: ["Not in a vault"], short: 0 };
  const short = Math.max(0, Math.round(cost.amount - covered));
  if (short < 1) return { detail: [`Covered in ${cost.vaultName}`], short: 0 };
  return { detail: [`${cost.vaultName} has `, Math.round(covered), ", "], short };
}

/** Income expected, the month that opens and the costs due in the next 30 days, by date. */
export function comingUp({
  occurrences,
  next,
  costs,
  today,
}: {
  occurrences: IncomeOccurrence[];
  next: NextMonthStart;
  costs: DatedCost[];
  today: Date;
}): { items: ComingUpItem[]; in: number; out: number } {
  const until = new Date(today.getTime() + (COMING_UP_DAYS + 1) * DAY_MS);
  const income = occurrences
    .filter((o) => o.status === "expected" && o.dueOn >= today)
    .map((o): ComingUpItem => ({ key: `${o.scheduleId}:${o.dueOn.getTime()}`, date: o.dueOn, title: o.name, detail: ["Expected"], short: 0, amount: o.expected }));
  const due = costs.map((d): ComingUpItem => ({ key: `${d.cost.id}:${d.dueOn.getTime()}`, date: d.dueOn, title: d.cost.name, ...costDetail(d), amount: -d.cost.amount }));
  const items = [...income, ...monthStartItem(next), ...due].filter((i) => i.date < until).sort((a, b) => a.date.getTime() - b.date.getTime());
  const sum = (sign: 1 | -1) => items.reduce((s, i) => s + Math.max(0, sign * i.amount), 0);
  return { items, in: sum(1), out: sum(-1) };
}
