import { addUTCDays } from "@/lib/financial-period-utils";
import type { ExpectedFlow } from "./safe-to-spend-flows";

// Safe to spend until payday (ADR-067, ADR-068). Pure and client-safe: the
// query layer loads balances, commitments and payment history; these rules
// turn them into the Home card and the Advisor's answer.
//
//   safe = Σ spending wallets + income expected before payday
//          − commitments paid from a spending wallet
//          − what the Essentials block still has budgeted
//          − this period's planned saving not moved yet (ADR-083)
//
// A commitment's "paid from" wallet is the majority of its last 3 payments, so
// a one-off payment from another wallet doesn't flip it. No history → counted.
// Debtor installments never count; leisure vaults are optional (not committed).

export type CommitmentKind = "bill" | "installment" | "vault" | "essential" | "card" | "recurring" | "savings";

export type Commitment = {
  kind: CommitmentKind;
  name: string;
  amount: number;
  /** Wallet ids of past payments, most recent first (null = unknown wallet). */
  paymentWallets: (string | null)[];
  /** Installment for a debtor (or funded from savings): never counted. */
  forDebtor?: boolean;
};

export type OptionalSetAside = { name: string; amount: number };

export type SpendingWallet = { id: string; name: string; balance: number };

export type SafeToSpendInput = {
  spendingWallets: SpendingWallet[];
  commitments: Commitment[];
  /** Every wallet's name, for the "paid from X" lines. */
  walletNames: Map<string, string>;
  today: Date;
  /** Exclusive end of the financial period (payday). */
  periodEnd: Date;
  /** Usual spend per day from spending wallets, or null with no history. */
  usualDailySpend: number | null;
  /** Income inferred for this period, expected or late (ADR-068). */
  expectedIncome?: ExpectedFlow[];
  /** Leisure vault set-asides: shown, never subtracted. */
  optional?: OptionalSetAside[];
  /** Inputs of this period's planned saving (ADR-083); none → no savings line. */
  plan?: PlanInput;
};

export type PlanInput = {
  /** Income already received into spending wallets this period. */
  incomeReceived: number;
  /** Every budget item, all categories: what the plan spends in a period. */
  budget: number;
  /** Moved from spending wallets to savings wallets this period. */
  savedSoFar: number;
};

export type SavingsPlan = PlanInput & {
  /** Received + still expected income. */
  income: number;
  /** income − budget. */
  planned: number;
  /** planned − savedSoFar, never below 0: what's held back. */
  hold: number;
};

export type CommitmentGroup = { kind: CommitmentKind; total: number; names: string[] };
export type NotCounted = { label: string; total: number; names: string[] };

export type SafeToSpendState = "short" | "tight" | "comfortable" | "income-late";

export type SafeToSpend = {
  base: number;
  /** Income still expected before payday, added to the base. */
  incoming: ExpectedFlow[];
  incomingTotal: number;
  /** Income past its usual day by 3+ days: no longer counted. */
  lateIncome: ExpectedFlow[];
  optional: OptionalSetAside[];
  groups: CommitmentGroup[];
  committed: number;
  safe: number;
  daysLeft: number;
  perDay: number;
  usualDailySpend: number | null;
  /** Day the money runs out at the usual pace, when that's before payday. */
  runsOutOn: Date | null;
  state: SafeToSpendState;
  notCounted: NotCounted[];
  savings: SavingsPlan | null;
};

const DAY_MS = 86_400_000;
const HISTORY = 3;
const KIND_ORDER: CommitmentKind[] = ["bill", "installment", "vault", "essential", "card", "recurring", "savings"];
const DEBTORS_LABEL = "For debtors";

/** UTC midnight of the date's UTC day: stored dates and period bounds live there (ADR-081). */
function startOfDay(d: Date): Date {
  return addUTCDays(d, 0);
}

/** Majority wallet of the last 3 known payments; a tie goes to the most recent. */
export function paidFromWallet(paymentWallets: (string | null)[]): string | null {
  const recent = paymentWallets.filter((w): w is string => w !== null).slice(0, HISTORY);
  if (recent.length === 0) return null;
  const counts = new Map<string, number>();
  for (const w of recent) counts.set(w, (counts.get(w) ?? 0) + 1);
  let best = recent[0];
  for (const w of recent) if ((counts.get(w) ?? 0) > (counts.get(best) ?? 0)) best = w;
  return best;
}

/** Days from today (included) to the period end (excluded), at least 1. */
export function daysUntil(today: Date, periodEnd: Date): number {
  const diff = Math.round((startOfDay(periodEnd).getTime() - startOfDay(today).getTime()) / DAY_MS);
  return Math.max(1, diff);
}

export function safeToSpendState(
  safe: number,
  perDay: number,
  usual: number | null,
  incomeLate = false,
): SafeToSpendState {
  if (incomeLate) return "income-late";
  if (safe < 0) return "short";
  if (usual !== null && perDay < usual) return "tight";
  return "comfortable";
}

function runsOutOn(safe: number, usual: number | null, today: Date, daysLeft: number): Date | null {
  if (usual === null || usual <= 0 || safe < 0) return null;
  const days = Math.floor(safe / usual);
  if (days >= daysLeft) return null;
  return addUTCDays(today, days);
}

function addTo<T extends { total: number; names: string[] }>(map: Map<string, T>, key: string, make: () => T, c: Commitment) {
  const entry = map.get(key) ?? make();
  entry.total += c.amount;
  entry.names.push(c.name);
  map.set(key, entry);
}

/** Splits commitments into counted groups (by kind) and not-counted (by paying wallet). */
export function splitCommitments(
  commitments: Commitment[],
  spendingIds: Set<string>,
  walletNames: Map<string, string>,
): { groups: CommitmentGroup[]; notCounted: NotCounted[] } {
  const groups = new Map<string, CommitmentGroup>();
  const notCounted = new Map<string, NotCounted>();
  for (const c of commitments) {
    if (c.amount <= 0) continue;
    if (c.forDebtor) {
      addTo(notCounted, DEBTORS_LABEL, () => ({ label: DEBTORS_LABEL, total: 0, names: [] }), c);
      continue;
    }
    const from = paidFromWallet(c.paymentWallets);
    if (from === null || spendingIds.has(from)) {
      addTo(groups, c.kind, () => ({ kind: c.kind, total: 0, names: [] }), c);
    } else {
      const label = `Paid from ${walletNames.get(from) ?? "another wallet"}`;
      addTo(notCounted, from, () => ({ label, total: 0, names: [] }), c);
    }
  }
  return {
    groups: KIND_ORDER.flatMap((k) => groups.get(k) ?? []),
    notCounted: [...notCounted.values()].sort((a, b) => b.total - a.total),
  };
}

/** This period's planned saving (income − budget) and what of it is still to set aside. */
export function savingsPlan(plan: PlanInput, incomingTotal: number): SavingsPlan {
  const income = plan.incomeReceived + incomingTotal;
  const planned = income - plan.budget;
  return { ...plan, income, planned, hold: Math.max(0, planned - plan.savedSoFar) };
}

export function computeSafeToSpend(input: SafeToSpendInput): SafeToSpend {
  const spendingIds = new Set(input.spendingWallets.map((w) => w.id));
  const base = input.spendingWallets.reduce((s, w) => s + w.balance, 0);
  const flows = input.expectedIncome ?? [];
  const incoming = flows.filter((f) => f.status === "expected");
  const lateIncome = flows.filter((f) => f.status === "late");
  const incomingTotal = incoming.reduce((s, f) => s + f.amount, 0);
  const savings = input.plan ? savingsPlan(input.plan, incomingTotal) : null;
  const savingsLine: Commitment[] =
    savings && savings.hold > 0 ? [{ kind: "savings", name: "Income − budget", amount: savings.hold, paymentWallets: [] }] : [];
  const { groups, notCounted } = splitCommitments([...input.commitments, ...savingsLine], spendingIds, input.walletNames);
  const committed = groups.reduce((s, g) => s + g.total, 0);
  const safe = base + incomingTotal - committed;
  const daysLeft = daysUntil(input.today, input.periodEnd);
  const perDay = safe / daysLeft;
  return {
    base,
    incoming,
    incomingTotal,
    lateIncome,
    optional: (input.optional ?? []).filter((o) => o.amount > 0),
    groups,
    committed,
    safe,
    daysLeft,
    perDay,
    usualDailySpend: input.usualDailySpend,
    runsOutOn: runsOutOn(safe, input.usualDailySpend, input.today, daysLeft),
    state: safeToSpendState(safe, perDay, input.usualDailySpend, lateIncome.length > 0),
    notCounted,
    savings,
  };
}

/** Average spend per day; null without any days of history. */
export function averagePerDay(total: number, days: number): number | null {
  return days > 0 ? total / days : null;
}

export const COMMITMENT_LABELS: Record<CommitmentKind, string> = {
  bill: "Bills not paid yet",
  installment: "Installments still due",
  vault: "Vault set-asides left",
  essential: "Essentials still budgeted",
  card: "Card payments",
  recurring: "Due before payday, not in a vault",
  savings: "Savings this period",
};

/** "Internet, Gas, Admin" or "Internet, Gas +3". */
export function namesSummary(names: string[], max = 3): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max - 1).join(", ")} +${names.length - (max - 1)}`;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** What this period's plan sets aside to save: income minus budget (ADR-083). 0 without a budget. */
export function plannedSaving(savings: { income: number; budget: number } | null | undefined): number {
  return savings ? savings.income - savings.budget : 0;
}

/** "Dec 21" — the date's UTC calendar day, as stored dates and period bounds are built (ADR-081). */
export function shortDayLabel(d: Date): string {
  return `${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/**
 * What the Essentials block still has to cover this period (ADR-083): the
 * block's budget − its spend, never below 0 — overspend in one Essential eats
 * what another has left. One line, named after the categories with room left.
 */
export function essentialsStillBudgeted(rows: { category: string; budget: number; spent: number }[]): Commitment[] {
  const left = rows.reduce((s, r) => s + r.budget - r.spent, 0);
  if (left <= 0) return [];
  const withRoom = rows
    .filter((r) => r.budget > r.spent)
    .sort((a, b) => b.budget - b.spent - (a.budget - a.spent))
    .map((r) => r.category);
  return [{ kind: "essential", name: withRoom.join(", "), amount: left, paymentWallets: [] }];
}

/** True while expected income hasn't landed and the spending wallets are below zero until it does. */
export function needsCoverUntilIncome(data: Pick<SafeToSpend, "base" | "incoming">): boolean {
  return data.incoming.length > 0 && data.base < 0;
}
