// Costs that come back, covered by date (ADR-093). Spare money (what's left
// at month end, a prima, any extra) first covers what's due before the next
// prima, soonest first; the rest is savings. Pure and client-safe.

import { utcDayNumber } from "@/lib/financial-period-utils";
import { addMonthsClamped } from "@/lib/income-display";
import { compareCoverage } from "@/lib/vault-allocation";

export type PlanCost = {
  id: string;
  name: string;
  amount: number;
  everyMonths: number;
  nextOn: Date;
  categoryId: string | null;
  vaultId: string | null;
  vaultName: string | null;
  /** Its envelope in that vault, not capped to one cycle. */
  earmarked: number;
  vaultPriority: number | null;
  /** Its monthly part is in its category's budget (every 1–4 months, ADR-084). */
  inBudget: boolean;
};

/** A payment line of the prima's split: paid each time it lands (ADR-092). */
export type PlanPayment = {
  id: string;
  name: string;
  amount: number;
  categoryId: string | null;
  /** How it comes back in the history, when that isn't with each prima. */
  found: { everyMonths: number; nextOn: Date } | null;
};

export type PlanVault = { id: string; name: string; balance: number };
export type PlanPrima = { scheduleId: string; name: string; amount: number; dueOn: Date };

export type CostPlan = {
  costs: PlanCost[];
  payments: PlanPayment[];
  vaults: PlanVault[];
  /** Primas still to come, soonest first. */
  primas: PlanPrima[];
};

/** One time a cost is due, and what its vault already holds for it. */
export type DatedCost = { cost: PlanCost; dueOn: Date; covered: number };

const HALF_YEAR = 6;
const EPS = 0.5;

// ─── What's due, and what's saved for it ─────────────────────────────────────

type Slot = DatedCost & { cycle: number };

function slotsBefore(cost: PlanCost, until: Date): Slot[] {
  const slots: Slot[] = [];
  for (let cycle = 0; ; cycle++) {
    const dueOn = cycle === 0 ? cost.nextOn : addMonthsClamped(cost.nextOn, cycle * Math.max(1, cost.everyMonths));
    if (dueOn >= until) return slots;
    slots.push({ cost, dueOn, covered: 0, cycle });
  }
}

/** Each envelope, trimmed from the last due when the vault can't back them all. */
function envelopes(costs: PlanCost[], balance: number): Map<string, number> {
  const own = new Map(costs.map((c) => [c.id, Math.max(0, c.earmarked)]));
  let excess = [...own.values()].reduce((s, v) => s + v, 0) - Math.max(0, balance);
  for (const c of [...costs].sort((a, b) => b.nextOn.getTime() - a.nextOn.getTime())) {
    if (excess <= 0) break;
    const held = own.get(c.id) ?? 0;
    const cut = Math.min(held, excess);
    own.set(c.id, held - cut);
    excess -= cut;
  }
  return own;
}

/** Vault money in no envelope reaches costs in the Vaults page's order, later cycles last. */
function unassignedOrder(a: Slot, b: Slot): number {
  const item = (s: Slot) => ({ id: s.cost.id, name: s.cost.name, estimatedAmount: s.cost.amount, nextDueDate: s.dueOn, vaultPriority: s.cost.vaultPriority });
  return a.cycle - b.cycle || compareCoverage(item(a), item(b));
}

function fill(slots: Slot[], money: number) {
  let left = money;
  for (const s of slots) {
    const add = Math.min(left, s.cost.amount - s.covered);
    s.covered += add;
    left -= add;
  }
}

/** Every time a planned cost is due before `until` (overdue included), by date, with what's saved for it. */
export function datedCosts(plan: Pick<CostPlan, "costs" | "vaults">, until: Date): DatedCost[] {
  const slots = plan.costs.flatMap((c) => slotsBefore(c, until));
  for (const vault of plan.vaults) {
    const costs = plan.costs.filter((c) => c.vaultId === vault.id);
    const own = envelopes(costs, vault.balance);
    for (const c of costs) fill(slots.filter((s) => s.cost === c), own.get(c.id) ?? 0);
    const unassigned = Math.max(0, vault.balance - [...own.values()].reduce((s, v) => s + v, 0));
    fill(slots.filter((s) => s.cost.vaultId === vault.id).sort(unassignedOrder), unassigned);
  }
  return slots
    .sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime())
    .map(({ cost, dueOn, covered }) => ({ cost, dueOn, covered }));
}

export function missing(d: DatedCost): number {
  return Math.max(0, d.cost.amount - d.covered);
}

/** Costs covered by date only: the ones in a monthly budget come out of each salary. */
export function byDateBefore(plan: Pick<CostPlan, "costs" | "vaults">, until: Date): DatedCost[] {
  return datedCosts(plan, until).filter((d) => !d.cost.inBudget);
}

// ─── Horizons ────────────────────────────────────────────────────────────────

export type Horizons = {
  /** The next prima, and the one after it; half years without a prima declared. */
  next: Date;
  after: Date;
  hasPrima: boolean;
};

export function horizons(primas: PlanPrima[], today: Date): Horizons {
  const next = primas[0]?.dueOn ?? addMonthsClamped(today, HALF_YEAR);
  return { next, after: primas[1]?.dueOn ?? addMonthsClamped(next, HALF_YEAR), hasPrima: primas.length > 0 };
}

/** The first prima after `day`: how far an income landing that day has to reach. */
export function nextPrimaAfter(primas: PlanPrima[], day: Date): Date {
  return primas.find((p) => p.dueOn > day)?.dueOn ?? addMonthsClamped(day, HALF_YEAR);
}

/** Until the next prima, and from it to the one after. */
export function planGroups(plan: CostPlan, today: Date): { now: DatedCost[]; later: DatedCost[]; horizons: Horizons } {
  const h = horizons(plan.primas, today);
  const all = byDateBefore(plan, h.after);
  return { now: all.filter((d) => d.dueOn < h.next), later: all.filter((d) => d.dueOn >= h.next), horizons: h };
}

// ─── Lines and totals ────────────────────────────────────────────────────────

/** A cost over a stretch of time: "Skin Care, 2 times". */
export type CostLine = { cost: PlanCost; dates: Date[]; total: number; saved: number };

export function costLines(dated: DatedCost[]): CostLine[] {
  const lines = new Map<string, CostLine>();
  for (const d of dated) {
    const line = lines.get(d.cost.id) ?? { cost: d.cost, dates: [], total: 0, saved: 0 };
    line.dates.push(d.dueOn);
    line.total += d.cost.amount;
    line.saved += d.covered;
    lines.set(d.cost.id, line);
  }
  return [...lines.values()];
}

export function totals(dated: DatedCost[]): { total: number; saved: number; missing: number } {
  const total = dated.reduce((s, d) => s + d.cost.amount, 0);
  const saved = dated.reduce((s, d) => s + d.covered, 0);
  return { total, saved, missing: total - saved };
}

// ─── Sharing spare money ─────────────────────────────────────────────────────

export type CostNeed = { id: string; name: string; dueOn: Date; toGo: number };

/** Costs still short that have a vault to keep the money in, soonest first; one that repeats counts once. */
export function costNeeds(dated: DatedCost[]): CostNeed[] {
  const needs = new Map<string, CostNeed>();
  for (const d of dated) {
    const short = missing(d);
    if (short < EPS || !d.cost.vaultId) continue;
    const need = needs.get(d.cost.id);
    if (need) need.toGo += short;
    else needs.set(d.cost.id, { id: d.cost.id, name: d.cost.name, dueOn: d.dueOn, toGo: short });
  }
  return [...needs.values()].map((n) => ({ ...n, toGo: Math.round(n.toGo) }));
}

/** `amount` over the costs by date, whole pesos; `rest` is what none of them needs. */
export function shareByDate(amount: number, dated: DatedCost[]): { byCost: Map<string, number>; rest: number } {
  const byCost = new Map<string, number>();
  let rest = Math.max(0, Math.round(amount));
  for (const d of dated) {
    const part = d.cost.vaultId ? Math.min(rest, Math.round(missing(d))) : 0;
    if (part <= 0) continue;
    byCost.set(d.cost.id, (byCost.get(d.cost.id) ?? 0) + part);
    rest -= part;
  }
  return { byCost, rest };
}

// ─── On track ────────────────────────────────────────────────────────────────

export type Pace = {
  /** Saved a month until the horizon, this gets there. */
  monthly: number;
  onTrack: boolean;
  /** The first cost that doesn't fit, when off track. */
  firstShort: DatedCost | null;
};

/** Month ends up to `day`: chances to set something aside before it. */
function closesBefore(paydays: Date[], day: Date): number {
  return paydays.filter((p) => p <= day).length;
}

/**
 * On track while everything due by each date fits in what's usually left
 * (`capacity` a month) at the month ends before it, so skipping a month is
 * fine until it isn't. `paydays` are the ones still to come. `capacity` null
 * (no history) can't tell, so it doesn't warn.
 */
export function pace(dated: DatedCost[], paydays: Date[], until: Date, capacity: number | null): Pace {
  const monthly = totals(dated).missing / Math.max(1, closesBefore(paydays, until));
  if (capacity === null) return { monthly, onTrack: true, firstShort: null };
  let owed = 0;
  for (const d of dated) {
    owed += missing(d);
    const fits = owed <= Math.max(0, capacity) * closesBefore(paydays, d.dueOn);
    if (missing(d) >= EPS && !fits) return { monthly, onTrack: false, firstShort: d };
  }
  return { monthly, onTrack: true, firstShort: null };
}

/** What a usual month leaves: the median income less the budget. Null under three months. */
export function usualCapacity(incomes: number[], budget: number): number | null {
  if (incomes.length < 3) return null;
  const sorted = [...incomes].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) - budget;
}

// ─── Editing the plan ────────────────────────────────────────────────────────

/** Where a cost is paid from: "vault:<id>", "new" (a vault named `newVault`), "prima" or "skip". */
export type PlanChoice = { to: string; newVault?: string };
/** By row: `cost:<id>`, `payment:<id>`, or a found cost's own key. */
export type PlanChoices = Record<string, PlanChoice>;

export const COST_ROW = "cost:";
export const PAYMENT_ROW = "payment:";
export const VAULT_CHOICE = "vault:";

/** A prima lands every six months, so only a cost with that cadence can be paid from each one. */
export function canPayFromPrima(everyMonths: number, hasPrima: boolean): boolean {
  return hasPrima && everyMonths === HALF_YEAR;
}

function targetVault(plan: CostPlan, choice: PlanChoice): PlanVault {
  if (choice.to === "new") {
    const name = choice.newVault?.trim() || "New vault";
    return plan.vaults.find((v) => v.name === name) ?? { id: `new:${name}`, name, balance: 0 };
  }
  const id = choice.to.slice(VAULT_CHOICE.length);
  return plan.vaults.find((v) => v.id === id) ?? { id, name: "", balance: 0 };
}

function addToVault(vaults: PlanVault[], vault: PlanVault, delta: number): PlanVault[] {
  const known = vaults.some((v) => v.id === vault.id) ? vaults : [...vaults, vault];
  return known.map((v) => (v.id === vault.id ? { ...v, balance: v.balance + delta } : v));
}

function applyToCost(plan: CostPlan, cost: PlanCost, choice: PlanChoice): CostPlan {
  const others = plan.costs.filter((c) => c !== cost);
  if (choice.to === "skip") return { ...plan, costs: others };
  if (choice.to === "prima") {
    const payment = { id: cost.id, name: cost.name, amount: cost.amount, categoryId: cost.categoryId, found: null };
    return { ...plan, costs: others, payments: [...plan.payments, payment] };
  }
  const vault = targetVault(plan, choice);
  // Its own envelope goes with it.
  const from = plan.vaults.find((v) => v.id === cost.vaultId);
  const money = from ? Math.min(Math.max(0, cost.earmarked), Math.max(0, from.balance)) : 0;
  const left = from ? addToVault(plan.vaults, from, -money) : plan.vaults;
  const moved = { ...cost, vaultId: vault.id, vaultName: vault.name, earmarked: money };
  return { ...plan, vaults: addToVault(left, vault, money), costs: plan.costs.map((c) => (c === cost ? moved : c)) };
}

/** When a payment line is due once it's a cost of its own: as in the history, else with each prima. */
export function paymentAsCost(payment: PlanPayment, primas: PlanPrima[], today: Date): { everyMonths: number; nextOn: Date } {
  return payment.found ?? { everyMonths: HALF_YEAR, nextOn: primas[0]?.dueOn ?? addMonthsClamped(today, HALF_YEAR) };
}

function applyToPayment(plan: CostPlan, payment: PlanPayment, choice: PlanChoice, today: Date): CostPlan {
  if (choice.to === "prima") return plan;
  const payments = plan.payments.filter((p) => p !== payment);
  if (choice.to === "skip") return { ...plan, payments };
  const vault = targetVault(plan, choice);
  const cost: PlanCost = {
    id: payment.id,
    name: payment.name,
    amount: payment.amount,
    ...paymentAsCost(payment, plan.primas, today),
    categoryId: payment.categoryId,
    vaultId: vault.id,
    vaultName: vault.name,
    earmarked: 0,
    vaultPriority: null,
    inBudget: false,
  };
  return { ...plan, payments, vaults: addToVault(plan.vaults, vault, 0), costs: [...plan.costs, cost] };
}

/** The plan as it would be with the choices saved. */
export function applyChoices(plan: CostPlan, choices: PlanChoices, today: Date): CostPlan {
  let next = plan;
  for (const [key, choice] of Object.entries(choices)) {
    const cost = next.costs.find((c) => key === `${COST_ROW}${c.id}`);
    const payment = next.payments.find((p) => key === `${PAYMENT_ROW}${p.id}`);
    if (cost) next = applyToCost(next, cost, choice);
    else if (payment) next = applyToPayment(next, payment, choice, today);
  }
  return next;
}

export type PrimaOutcome = { name: string; dueOn: Date; setAside: number; stays: number };

/** What the next prima sets aside, once what's due before it is covered, and what stays in savings. */
export function primaOutcome(plan: CostPlan, today: Date): PrimaOutcome | null {
  const prima = plan.primas[0];
  if (!prima) return null;
  const setAside = Math.round(totals(planGroups(plan, today).later).missing);
  const paid = plan.payments.reduce((s, p) => s + p.amount, 0);
  return { name: prima.name, dueOn: prima.dueOn, setAside, stays: prima.amount - paid - setAside };
}

/** Another planned cost due the same day, as often, and at least as big: likely the same one twice. */
export function twinOf(cost: PlanCost, costs: PlanCost[]): PlanCost | null {
  const day = utcDayNumber(cost.nextOn);
  const bigger = (c: PlanCost) => c.amount > cost.amount || (c.amount === cost.amount && c.id < cost.id);
  return costs.find((c) => c.id !== cost.id && c.everyMonths === cost.everyMonths && utcDayNumber(c.nextOn) === day && bigger(c)) ?? null;
}
