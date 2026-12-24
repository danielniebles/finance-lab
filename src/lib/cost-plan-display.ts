// Labels for the plan of costs that come back (ADR-093). Pure and client-safe.

import { everyLabel, type CostCandidate } from "@/lib/cost-candidates";
import {
  canPayFromPrima,
  COST_ROW,
  costLines,
  PAYMENT_ROW,
  planGroups,
  primaOutcome,
  applyChoices,
  totals,
  twinOf,
  VAULT_CHOICE,
  type CostLine,
  type CostPlan,
  type PlanChoice,
  type PlanChoices,
  type PlanCost,
  type PlanPayment,
  type PlanPrima,
  type PlanVault,
  type PrimaOutcome,
} from "@/lib/cost-plan";
import { MONTH_NAMES } from "@/lib/format";
import { shortDayLabel } from "@/lib/safe-to-spend-display";

/** Home's "See plan" lands on this section of Blocks. */
export const COSTS_SECTION_ID = "costs-that-come-back";

function list(items: string[], type: "conjunction" | "disjunction" = "conjunction"): string {
  return new Intl.ListFormat("en", { type }).format(items);
}

function month(d: Date): string {
  return MONTH_NAMES[d.getUTCMonth()];
}

/** "the June prima", or "June" when no prima is declared. */
export function horizonLabel(day: Date, hasPrima: boolean): string {
  return hasPrima ? `the ${month(day)} prima` : month(day);
}

/** "Mar 2027" */
export function monthYearLabel(d: Date): string {
  return `${month(d).slice(0, 3)} ${d.getUTCFullYear()}`;
}

/** "Mar" */
export function monthShort(d: Date): string {
  return month(d).slice(0, 3);
}

/** "Bicicleta, Malla and 3 more" */
export function shortList(names: string[], max = 3): string {
  return names.length > max ? `${names.slice(0, max - 1).join(", ")} and ${names.length - max + 1} more` : names.join(", ");
}

/** "Save 1 change", "Save 3 changes" */
export function changesLabel(n: number): string {
  return `${n} ${n === 1 ? "change" : "changes"}`;
}

/** What a save leaves alone: "3 chosen. The other 8 stay here." */
export function chosenHint(chosen: number, total: number): string {
  const rest = total - chosen;
  if (rest === 0) return `${chosen} chosen.`;
  return `${chosen} chosen. ${rest === 1 ? "The other one stays" : `The other ${rest} stay`} here.`;
}

/** "Dec 29", or "Feb and May" for a cost due more than once. */
export function datesLabel(dates: Date[]): string {
  if (dates.length === 1) return shortDayLabel(dates[0]);
  return list(dates.map((d) => month(d).slice(0, 3)));
}

export function lineName(line: Pick<CostLine, "cost" | "dates">): string {
  return line.dates.length > 1 ? `${line.cost.name}, ${line.dates.length} times` : line.cost.name;
}

/** "June and December": when each prima lands. */
export function primaMonths(primas: PlanPrima[]): string {
  return list([...new Set(primas.slice(0, 2).map((p) => month(p.dueOn)))]);
}

/** "Suplements and Fish, every 3 or 4 months" */
export function candidatesSummary(candidates: Pick<CostCandidate, "name" | "everyMonths">[]): string {
  const names = candidates.length > 2 ? `${candidates[0].name}, ${candidates[1].name} and ${candidates.length - 2} more` : list(candidates.map((c) => c.name));
  return `${names}, ${cadencesLabel(candidates.map((c) => c.everyMonths))}`;
}

/** "every 3 or 4 months"; "every 3 months or every year" when they mix. */
export function cadencesLabel(cadences: number[]): string {
  const sorted = [...new Set(cadences)].sort((a, b) => a - b);
  if (sorted.length > 1 && sorted.every((m) => m > 1 && m < 6)) return `every ${list(sorted.map(String), "disjunction")} months`;
  return list(sorted.map(everyLabel), "disjunction");
}

// ─── Where a cost is paid from ───────────────────────────────────────────────

export type ChoiceOption = { value: string; label: string };

/** Every recurring vault, a new one, each prima when the cost comes with it, or nothing. */
export function choiceOptions(vaults: PlanVault[], everyMonths: number, hasPrima: boolean): ChoiceOption[] {
  return [
    ...vaults.map((v) => ({ value: `${VAULT_CHOICE}${v.id}`, label: v.name })),
    { value: "new", label: "New vault…" },
    ...(canPayFromPrima(everyMonths, hasPrima) ? [{ value: "prima", label: "Each prima" }] : []),
    { value: "skip", label: "Don't plan" },
  ];
}

export type PlannedRow = {
  key: string;
  name: string;
  amount: number;
  when: string;
  saved: number;
  everyMonths: number;
  current: PlanChoice | null;
  /** Something odd about the row, in words. */
  warning: string | null;
};

export type PlannedGroup = { key: string; title: string; total: number; saved: number | null; rows: PlannedRow[] };

function currentOf(cost: PlanCost): PlanChoice | null {
  return cost.vaultId ? { to: `${VAULT_CHOICE}${cost.vaultId}` } : null;
}

function twinWarning(cost: PlanCost, costs: PlanCost[]): string | null {
  const twin = twinOf(cost, costs);
  return twin ? `Same day as ${twin.name}${twin.vaultName ? `, already in ${twin.vaultName}` : ""}.` : null;
}

function costRow(line: CostLine, plan: CostPlan): PlannedRow {
  return {
    key: `${COST_ROW}${line.cost.id}`,
    name: lineName(line),
    amount: line.total,
    when: datesLabel(line.dates),
    saved: Math.round(line.saved),
    everyMonths: line.cost.everyMonths,
    current: currentOf(line.cost),
    warning: twinWarning(line.cost, plan.costs),
  };
}

function plainRow(cost: PlanCost, when: string, plan: CostPlan): PlannedRow {
  return { ...costRow({ cost, dates: [cost.nextOn], total: cost.amount, saved: 0 }, plan), when };
}

function paymentRow(p: PlanPayment, primas: PlanPrima[]): PlannedRow {
  return {
    key: `${PAYMENT_ROW}${p.id}`,
    name: p.name,
    amount: p.amount,
    when: primaMonths(primas),
    saved: 0,
    everyMonths: 6,
    current: { to: "prima" },
    warning: p.found ? `Your history has it once a year, around ${shortDayLabel(p.found.nextOn)}. Each prima pays it, so twice.` : null,
  };
}

/** The Planned tab: by date around the next prima, then the ones no prima waits for. */
export function plannedGroups(plan: CostPlan, today: Date): PlannedGroup[] {
  const { now, later, horizons: h } = planGroups(plan, today);
  const listed = new Set([...now, ...later].map((d) => d.cost.id));
  const beyond = plan.costs.filter((c) => !c.inBudget && !listed.has(c.id));
  const monthly = plan.costs.filter((c) => c.inBudget);
  const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0);
  const dated = (key: string, title: string, group: typeof now): PlannedGroup => {
    const { total, saved } = totals(group);
    return { key, title, total, saved: Math.round(saved), rows: costLines(group).map((l) => costRow(l, plan)) };
  };
  const groups: PlannedGroup[] = [
    dated("now", `Until ${horizonLabel(h.next, h.hasPrima)}`, now),
    dated("later", `From ${horizonLabel(h.next, h.hasPrima)}`, later),
    { key: "prima", title: "Paid the day each prima lands", total: sum(plan.payments), saved: null, rows: plan.payments.map((p) => paymentRow(p, plan.primas)) },
    {
      key: "monthly",
      title: "Out of each salary",
      total: sum(monthly),
      saved: null,
      rows: monthly.map((c) => plainRow(c, `${everyLabel(c.everyMonths)} · ${monthYearLabel(c.nextOn)}`, plan)),
    },
    { key: "beyond", title: "Further ahead", total: sum(beyond), saved: null, rows: beyond.map((c) => plainRow(c, monthYearLabel(c.nextOn), plan)) },
  ];
  return groups.filter((g) => g.rows.length > 0);
}

/** Choices that differ from how each row is paid today. */
export function changedChoices(plan: CostPlan, choices: PlanChoices): PlanChoices {
  const current = new Map<string, string | undefined>([
    ...plan.costs.map((c) => [`${COST_ROW}${c.id}`, currentOf(c)?.to] as const),
    ...plan.payments.map((p) => [`${PAYMENT_ROW}${p.id}`, "prima"] as const),
  ]);
  return Object.fromEntries(Object.entries(choices).filter(([key, c]) => current.has(key) && current.get(key) !== c.to));
}

/** The next prima before and after the choices; null when there's none or it doesn't move. */
export function outcomeChange(plan: CostPlan, choices: PlanChoices, today: Date): { before: PrimaOutcome; after: PrimaOutcome } | null {
  const before = primaOutcome(plan, today);
  const after = primaOutcome(applyChoices(plan, choices, today), today);
  return before && after ? { before, after } : null;
}
