// What Home asks of the user (ADR-092, ADR-093): the short to-do list, and
// what the next 30 days bring. Each to-do leaves the page once it's done.
// Pure and client-safe.

import { candidatesSummary } from "@/lib/cost-plan-display";
import type { CostCandidate } from "@/lib/cost-candidates";
import type { DatedCost } from "@/lib/cost-plan";
import { MONTH_NAMES } from "@/lib/format";
import type { UnpaidBill } from "@/lib/home-insights";
import type { IncomeOccurrence } from "@/lib/income-display";
import { isForDebtor } from "@/lib/installment-display";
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

/** A bill or an installment slot of the next month. `note`: "8 of 12", with the debtor's name when it's theirs. */
export type MonthLine = { key: string; name: string; note?: string; amount: number };

/** The next financial month opening: what it asks for on day one. `endsOn` is its last day. */
export type NextMonthStart = { month: number; year: number; startsOn: Date; endsOn: Date; bills: MonthLine[]; installments: MonthLine[]; debtors: MonthLine[] };

export type MonthDetail = NextMonthStart & { totals: { bills: number; installments: number; debtors: number; yours: number } };

/** Its lines biggest first, with their totals. Debtors' slots are theirs: listed, never in `yours` (as in Safe to spend and Blocks). */
export function monthDetail(next: NextMonthStart): MonthDetail {
  const sorted = (lines: MonthLine[]) => [...lines].sort((a, b) => b.amount - a.amount);
  const total = (lines: MonthLine[]) => lines.reduce((s, l) => s + l.amount, 0);
  const bills = total(next.bills);
  const installments = total(next.installments);
  return {
    ...next,
    bills: sorted(next.bills),
    installments: sorted(next.installments),
    debtors: sorted(next.debtors),
    totals: { bills, installments, debtors: total(next.debtors), yours: bills + installments },
  };
}

type Slot = Pick<DueThisMonth, "installmentNum" | "amount" | "payment"> & {
  installment: Pick<DueThisMonth["installment"], "id" | "description" | "numInstallments" | "debtorId" | "debtorName" | "fundingAccountId">;
};

/** Unpaid slots split between the user's own and the ones bought for a debtor. */
export function slotLines(due: Slot[]): { installments: MonthLine[]; debtors: MonthLine[] } {
  const unpaid = due.filter((d) => d.payment === null);
  const line = ({ installment: i, installmentNum, amount }: Slot): MonthLine => {
    const slot = `${installmentNum} of ${i.numInstallments}`;
    return { key: `${i.id}:${installmentNum}`, name: i.description, note: i.debtorName ? `${i.debtorName} · ${slot}` : slot, amount };
  };
  return {
    installments: unpaid.filter((d) => !isForDebtor(d.installment)).map(line),
    debtors: unpaid.filter((d) => isForDebtor(d.installment)).map(line),
  };
}

function count(n: number, one: string): string {
  return `${n} ${n === 1 ? one : `${one}s`}`;
}

/** Key of the item that opens the month's detail. */
export const MONTH_ITEM = "month";

function monthStartItem({ month, startsOn, bills, installments, debtors, totals }: MonthDetail): ComingUpItem[] {
  if (bills.length + installments.length + debtors.length === 0) return [];
  const parts = [...(bills.length > 0 ? [count(bills.length, "bill")] : []), ...(installments.length > 0 ? [count(installments.length, "installment")] : [])];
  const detail = parts.length > 0 ? parts.join(" and ") : "Nothing of yours to pay";
  return [{ key: MONTH_ITEM, date: startsOn, title: `${MONTH_NAMES[month - 1]} starts`, detail: [detail], short: 0, amount: 0 - totals.yours }];
}

function costDetail({ cost, covered }: DatedCost): Pick<ComingUpItem, "detail" | "short"> {
  if (!cost.vaultId) return { detail: ["Not in a vault"], short: 0 };
  const short = Math.max(0, Math.round(cost.amount - covered));
  if (short < 1) return { detail: [`Covered in ${cost.vaultName}`], short: 0 };
  return { detail: [`${cost.vaultName} has `, Math.round(covered), ", "], short };
}

export type ComingUp = { items: ComingUpItem[]; month: MonthDetail; in: number; out: number };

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
}): ComingUp {
  const month = monthDetail(next);
  const until = new Date(today.getTime() + (COMING_UP_DAYS + 1) * DAY_MS);
  const income = occurrences
    .filter((o) => o.status === "expected" && o.dueOn >= today)
    .map((o): ComingUpItem => ({ key: `${o.scheduleId}:${o.dueOn.getTime()}`, date: o.dueOn, title: o.name, detail: ["Expected"], short: 0, amount: o.expected }));
  const due = costs.map((d): ComingUpItem => ({ key: `${d.cost.id}:${d.dueOn.getTime()}`, date: d.dueOn, title: d.cost.name, ...costDetail(d), amount: -d.cost.amount }));
  const items = [...income, ...monthStartItem(month), ...due].filter((i) => i.date < until).sort((a, b) => a.date.getTime() - b.date.getTime());
  const sum = (sign: 1 | -1) => items.reduce((s, i) => s + Math.max(0, sign * i.amount), 0);
  return { items, month, in: sum(1), out: sum(-1) };
}
