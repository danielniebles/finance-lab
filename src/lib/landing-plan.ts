// What to do with a prima, bonus or any extra when it lands (ADR-093): its
// payments, then what's due before the next prima, soonest first, then the
// split lines the user keeps, and the rest to savings. Pure and client-safe.

import { byDateBefore, costNeeds, nextPrimaAfter, shareByDate, type CostNeed, type CostPlan } from "@/lib/cost-plan";
import { splitAmounts, type IncomeKindValue, type RuleLike } from "@/lib/income-display";

/** Salaries are for the month and saving; every other income is spare money. */
export function isExtra(kind: IncomeKindValue): boolean {
  return kind !== "SALARY";
}

export type LandingPlan = {
  /** Pesos per rule, in rule order. */
  rules: number[];
  costs: (CostNeed & { amount: number })[];
  /** What's left once everything above is moved. */
  rest: number;
  /** The next prima: how far the costs reach. */
  until: Date;
};

/** `ahead`: it hasn't landed yet, so what's due before it is taken as covered by then. */
export function landingPlan(landed: number, rules: RuleLike[], plan: CostPlan, { dueOn, ahead }: { dueOn: Date; ahead: boolean }): LandingPlan {
  const until = nextPrimaAfter(plan.primas, dueOn);
  const dated = byDateBefore(plan, until).filter((d) => !ahead || d.dueOn >= dueOn);
  const wanted = splitAmounts(landed, rules).amounts;
  const payments = rules.reduce((s, r, i) => s + (r.amount == null ? 0 : wanted[i]), 0);
  const { byCost, rest: afterCosts } = shareByDate(landed - payments, dated);
  let rest = afterCosts;
  const amounts = rules.map((r, i) => {
    if (r.amount != null) return wanted[i];
    const part = Math.min(rest, wanted[i]);
    rest -= part;
    return part;
  });
  return { rules: amounts, costs: costNeeds(dated).map((n) => ({ ...n, amount: byCost.get(n.id) ?? 0 })), rest, until };
}

/** "Impuestos, Botox, SOAT and 3 more" */
export function namesAndMore(names: string[], max = 3): string {
  if (names.length <= max) return new Intl.ListFormat("en").format(names);
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}
