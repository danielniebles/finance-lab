// Costs found in the history and not planned yet (ADR-093): purchases every
// 1–4 months (ADR-084) and costs once or twice a year (ADR-092), as one list.
// Pure and client-safe.

import { COST_ROW, VAULT_CHOICE, type PlanChoice, type PlanChoices } from "@/lib/cost-plan";
import { PERIODIC_VAULT, setAsidePlan, type PeriodicPurchase } from "@/lib/periodic-purchases";
import { rollCycle } from "@/lib/recurring-utils";
import { costKey, YEARLY_KEY_PREFIX, YEARLY_VAULT, type YearlyCost } from "@/lib/yearly-costs";

export type CostCandidate = {
  /** The detection's own key, or `cost:<id>` for a planned cost whose vault was archived. A dismissal stores it. */
  key: string;
  name: string;
  categoryId: string | null;
  category: string;
  amount: number;
  everyMonths: number;
  nextOn: Date;
  /** Every 1–4 months: comes out of each salary, so its category's budget holds it. */
  inBudget: boolean;
  /** Its monthly part, whole pesos. */
  monthly: number;
  /** Only offered: nothing is chosen, or saved, until the user takes it. Null when there's none. */
  suggested: PlanChoice | null;
};

/** Left out by the user: found again, or a planned cost taken out. */
export type LeftOutCost = Pick<CostCandidate, "key" | "name" | "amount" | "everyMonths">;

export type VaultOfCategory = { id: string; name: string; categoryIds: string[] };

/** The vault already holding the category's costs, else the usual one for its kind (made when missing). */
export function suggestedVault(categoryId: string, inBudget: boolean, vaults: VaultOfCategory[]): PlanChoice {
  const usual = inBudget ? PERIODIC_VAULT : YEARLY_VAULT;
  const shared = [PERIODIC_VAULT, YEARLY_VAULT];
  const vault = vaults.find((v) => !shared.includes(v.name) && v.categoryIds.includes(categoryId)) ?? vaults.find((v) => v.name === usual);
  return vault ? { to: `vault:${vault.id}` } : { to: "new", newVault: usual };
}

/** Both detections as one list; a cost found by both is the frequent one. */
export function mergeCandidates(periodic: PeriodicPurchase[], yearly: YearlyCost[], vaults: VaultOfCategory[]): CostCandidate[] {
  const frequent = periodic.map((p) => ({
    key: p.key,
    name: p.name,
    categoryId: p.categoryId,
    category: p.category,
    amount: Math.round(p.amount),
    everyMonths: p.everyMonths,
    nextOn: p.nextOn,
    inBudget: true,
    monthly: p.monthly,
    suggested: suggestedVault(p.categoryId, true, vaults),
  }));
  const names = new Set(frequent.map((c) => costKey(c.name)));
  const rare = yearly
    .filter((c) => !names.has(costKey(c.name)))
    .map((c) => ({
      key: c.key,
      name: c.name,
      categoryId: c.categoryId,
      category: c.category,
      amount: c.amount,
      everyMonths: c.everyMonths,
      nextOn: c.nextOn,
      inBudget: false,
      monthly: Math.round(c.amount / c.everyMonths),
      suggested: suggestedVault(c.categoryId, false, vaults),
    }));
  return [...frequent, ...rare];
}

/** A cost out of the plan: inactive, with its history kept. */
export type RestingCost = {
  id: string;
  name: string;
  amount: number;
  everyMonths: number;
  nextOn: Date;
  categoryId: string | null;
  category: string | null;
  inBudget: boolean;
};

/**
 * Costs left without a vault when theirs was archived: to plan again, as they
 * were. Not the ones the user took out, nor the ones a prima or another cost
 * already pays. Only a vault already holding their category is suggested, so
 * a save never brings back the vault the user archived.
 */
export function costsToReplan(resting: RestingCost[], plannedNames: string[], dismissed: Set<string>, vaults: VaultOfCategory[], today: Date): CostCandidate[] {
  const planned = new Set(plannedNames.map(costKey));
  return resting
    .filter((c) => !dismissed.has(`${COST_ROW}${c.id}`) && !dismissed.has(`${YEARLY_KEY_PREFIX}${costKey(c.name)}`) && !planned.has(costKey(c.name)))
    .map((c) => {
      const own = suggestedVault(c.categoryId ?? "", c.inBudget, vaults);
      let nextOn = c.nextOn;
      while (nextOn < today) nextOn = rollCycle(nextOn, c.everyMonths);
      return {
        key: `${COST_ROW}${c.id}`,
        name: c.name,
        categoryId: c.categoryId,
        category: c.category ?? "",
        amount: c.amount,
        everyMonths: c.everyMonths,
        nextOn,
        inBudget: c.inBudget,
        monthly: Math.round(c.amount / Math.max(1, c.everyMonths)),
        suggested: own.to === "new" ? null : own,
      };
    });
}

/** The order of the list: what's due next goes first. */
export function soonestFirst(candidates: CostCandidate[]): CostCandidate[] {
  return [...candidates].sort((a, b) => a.nextOn.getTime() - b.nextOn.getTime() || a.name.localeCompare(b.name));
}

/** "Use all suggestions": fills the costs still to choose, never one the user already chose. */
export function withSuggestions(candidates: CostCandidate[], choices: PlanChoices): PlanChoices {
  const suggested = candidates.flatMap((c) => (c.suggested ? [[c.key, c.suggested] as const] : []));
  return { ...Object.fromEntries(suggested), ...choices };
}

/** The vault a choice names, in words: "Car expenses", or "Yearly costs (new)" when saving creates it. Null when it names none. */
export function vaultLabel(choice: PlanChoice, vaults: { id: string; name: string }[]): string | null {
  if (choice.to === "new") {
    const name = choice.newVault?.trim() || "New vault";
    return vaults.some((v) => v.name === name) ? name : `${name} (new)`;
  }
  return vaults.find((v) => choice.to === `${VAULT_CHOICE}${v.id}`)?.name ?? null;
}

export type Destination = { label: string; names: string[] };

/** "What changes", by where each chosen cost goes: vaults first, then the primas, then what's left out. */
export function destinations(candidates: CostCandidate[], choices: PlanChoices, vaults: { id: string; name: string }[]): Destination[] {
  const vaultLines = new Map<string, string[]>();
  const prima: string[] = [];
  const skipped: string[] = [];
  for (const c of candidates) {
    const choice = choices[c.key];
    if (!choice) continue;
    if (choice.to === "prima") prima.push(c.name);
    else if (choice.to === "skip") skipped.push(c.name);
    else {
      const label = `Into ${vaultLabel(choice, vaults) ?? "a vault"}`;
      vaultLines.set(label, [...(vaultLines.get(label) ?? []), c.name]);
    }
  }
  return [
    ...[...vaultLines].map(([label, names]) => ({ label, names })),
    { label: "Paid from each prima", names: prima },
    { label: "Moves to Not planned", names: skipped },
  ].filter((d) => d.names.length > 0);
}

export type CandidateEffect = {
  /** Added to the monthly budgets, and so to what vaults ask each month. */
  monthly: number;
  budgets: { categoryId: string; category: string; before: number; after: number }[];
  savingBefore: number;
  savingAfter: number;
};

/** What saving the choices changes: only frequent purchases touch budgets and the planned saving. */
export function candidateEffect(
  candidates: CostCandidate[],
  choices: PlanChoices,
  budgets: Record<string, number>,
  plannedToSave: number,
): CandidateEffect {
  const kept = candidates.filter((c) => choices[c.key]?.to === "new" || choices[c.key]?.to.startsWith("vault:"));
  const plan = setAsidePlan(
    kept.flatMap((c) => (c.inBudget && c.categoryId ? [{ categoryId: c.categoryId, category: c.category, monthly: c.monthly }] : [])),
    new Map(Object.entries(budgets)),
    plannedToSave,
  );
  return {
    monthly: plan.monthly,
    budgets: plan.budgets.map((b) => ({ categoryId: b.categoryId, category: b.category, before: b.budget, after: b.budget + b.adds })),
    savingBefore: plan.plannedBefore,
    savingAfter: plan.plannedAfter,
  };
}

/** The cadence where there's little room: "4 a year", "every 5 mo", "yearly". */
export function everyShort(months: number): string {
  if (months === 12) return "yearly";
  if (months === 1) return "monthly";
  return 12 % months === 0 ? `${12 / months} a year` : `every ${months} mo`;
}

/** "every 3 months", "twice a year", "every year". */
export function everyLabel(months: number): string {
  if (months === 12) return "every year";
  if (months === 6) return "twice a year";
  return months === 1 ? "every month" : `every ${months} months`;
}
