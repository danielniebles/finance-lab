import { Money } from "@/components/ds";
import { nextPrimaAfter } from "@/lib/cost-plan";
import { MONTH_NAMES } from "@/lib/format";
import type { IncomeOccurrence } from "@/lib/income-display";
import { isExtra, landingPlan, namesAndMore, type LandingPlan } from "@/lib/landing-plan";
import type { LoadedCostPlan } from "@/lib/queries/cost-plan";
import type { IncomeRuleRow, IncomeScheduleRow } from "@/lib/queries/income";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { SplitBar, SplitLegs } from "./split-view";

type Part = { key: string; title: string; sub: string; amount: number; swatch: string; rest?: boolean };

/** Where an extra's rest ends up: it stays when it landed in savings, else it's moved there. */
export function restTarget(schedule: IncomeScheduleRow, plan: LoadedCostPlan): { walletId: string; name: string } | null {
  if (schedule.walletIsSavings || !plan.savings) return null;
  return { walletId: plan.savings.id, name: plan.savings.name };
}

function restTitle(schedule: IncomeScheduleRow, plan: LoadedCostPlan): string {
  if (restTarget(schedule, plan)) return "Goes to savings";
  return schedule.walletIsSavings ? "Stays in savings" : `Stays in ${schedule.walletName}`;
}

function landingParts(landing: LandingPlan, schedule: IncomeScheduleRow, plan: LoadedCostPlan): Part[] {
  const withAmount = schedule.rules.map((rule, i) => ({ rule, amount: landing.rules[i] })).filter((r) => r.amount > 0);
  const payments = withAmount.filter((r) => r.rule.kind === "payment");
  const shares = withAmount.filter((r) => r.rule.kind !== "payment");
  const costs = landing.costs.filter((c) => c.amount > 0);
  const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0);
  const month = MONTH_NAMES[landing.until.getUTCMonth()];
  return [
    { key: "payments", title: namesAndMore(payments.map((p) => p.rule.targetName)), sub: "Paid now", amount: sum(payments), swatch: "bg-chart-4" },
    { key: "costs", title: `Known costs until ${month}`, sub: namesAndMore(costs.map((c) => c.name)), amount: sum(costs), swatch: "bg-chart-3" },
    ...shares.map((s) => ({ key: s.rule.id, title: s.rule.targetName, sub: s.amount === s.rule.cap ? "Reaches its goal" : `${s.rule.percent}% of it`, amount: s.amount, swatch: "bg-chart-2" })),
    { key: "rest", title: restTitle(schedule, plan), sub: "Yours to keep", amount: landing.rest, swatch: "bg-chart-1", rest: true },
  ].filter((p) => p.amount > 0);
}

/** An extra by date (ADR-093): what's paid, what's covered until the next prima, and what's kept. */
export function LandingSummary({ landing, schedule, plan }: { landing: LandingPlan; schedule: IncomeScheduleRow; plan: LoadedCostPlan }) {
  const parts = landingParts(landing, schedule, plan);
  return (
    <div className="flex flex-col gap-3">
      <div role="img" aria-label={parts.map((p) => p.title).join(", ")} className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-meter-track">
        {parts.map((p) => (
          <div key={p.key} className={p.swatch} style={{ flexGrow: p.amount }} />
        ))}
      </div>
      <ul className="flex flex-col">
        {parts.map((p) => (
          <li key={p.key} className="grid min-h-14 grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 py-2 first:border-t-0">
            <span aria-hidden className={cn("size-2.5 rounded-sm", p.swatch)} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">{p.title}</span>
              <span className="text-xs text-muted-foreground">{p.sub}</span>
            </span>
            <Money value={p.amount} className={cn("text-sm font-medium", p.rest && TONE_CLASSES.positive.text)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What an occurrence would do with `amount`. Before it lands, what's due first is taken as covered. */
export function landingFor(o: IncomeOccurrence, rules: IncomeRuleRow[], amount: number, plan: LoadedCostPlan): LandingPlan {
  const ahead = o.status === "expected";
  return landingPlan(amount, rules, plan, { dueOn: o.dueOn, ahead });
}

/** An income's plan: an extra goes by date, a salary by its split. */
export function IncomeBreakdown({ occurrence, schedule, amount, plan }: { occurrence: IncomeOccurrence; schedule: IncomeScheduleRow; amount: number; plan: LoadedCostPlan }) {
  if (isExtra(schedule.kind)) {
    return <LandingSummary landing={landingFor(occurrence, schedule.rules, amount, plan)} schedule={schedule} plan={plan} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <SplitBar rules={schedule.rules} amount={amount} />
      <SplitLegs rules={schedule.rules} amount={amount} walletName={schedule.walletName} />
    </div>
  );
}

/** "December": the prima an income landing that day has to reach. */
export function reachLabel(plan: LoadedCostPlan, dueOn: Date): string {
  return MONTH_NAMES[nextPrimaAfter(plan.primas, dueOn).getUTCMonth()];
}
