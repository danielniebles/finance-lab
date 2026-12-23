"use client";

import { useState } from "react";
import { FormDialog, FormFooter, Money, MoneyInput } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { keepBudget, raiseBudget, saveCostPlan, type PlanUndo } from "@/lib/actions/cost-plan";
import { cadencesLabel } from "@/lib/cost-plan-display";
import type { BudgetGap } from "@/lib/home-plan";
import { PERIODIC_VAULT } from "@/lib/periodic-purchases";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { BeforeAfter } from "./choice-row";
import type { PlanReview } from "./to-plan";
import { usePlanAction } from "./use-plan-action";

type Option = "set-aside" | "raise" | "keep";

/** The last months against today's budget. */
function MonthBars({ gap }: { gap: BudgetGap }) {
  const top = Math.max(gap.budget, ...gap.months.map((m) => m.spent)) || 1;
  return (
    <figure className="flex flex-col gap-2">
      <div className="relative flex h-28 items-end gap-2" role="img" aria-label={`${gap.name} in the last ${gap.months.length} months against its budget`}>
        {gap.months.map((m, i) => (
          <div key={i} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1 text-center">
            <Money value={m.spent} compact className="text-xs text-muted-foreground max-sm:hidden" />
            <div className="rounded-t-sm bg-chart-2" style={{ height: `${(m.spent / top) * 78}%` }} />
          </div>
        ))}
        <div aria-hidden className="absolute inset-x-0 border-t-2 border-dashed border-foreground/70" style={{ bottom: `${(gap.budget / top) * 78}%` }} />
      </div>
      <div aria-hidden className="flex gap-2 text-center text-xs text-muted-foreground">
        {gap.months.map((m, i) => (
          <span key={i} className="min-w-0 flex-1">
            {m.label}
          </span>
        ))}
      </div>
      <figcaption className="text-xs text-muted-foreground">
        Dashed line: budget today, <Money value={gap.budget} className="text-foreground" />
      </figcaption>
    </figure>
  );
}

function OptionCard({
  value,
  selected,
  title,
  detail,
  budget,
  onSelect,
  children,
}: {
  value: Option;
  selected: boolean;
  title: string;
  detail: React.ReactNode;
  budget: number;
  onSelect: (o: Option) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("rounded-xl border p-3 outline-offset-2 transition-colors has-[[type=radio]:focus-visible]:outline-2 has-[[type=radio]:focus-visible]:outline-ring", selected ? "border-primary bg-primary/5" : "border-border/60")}>
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <input type="radio" name="budget-option" value={value} checked={selected} onChange={() => onSelect(value)} className="sr-only" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-semibold">{title}</span>
          <span className="text-xs leading-relaxed text-muted-foreground">{detail}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="text-xs text-muted-foreground">Budget</span>
          <Money value={budget} className="text-sm font-medium" />
        </span>
      </label>
      {selected && children}
    </div>
  );
}

const SUBMIT: Record<Option, string> = { "set-aside": "Set aside", raise: "Raise it", keep: "Keep it" };

/** A budget below the usual month (ADR-093): set aside for what comes back, raise it, or keep it. */
export function BudgetDialog({ gap, review, onClose }: { gap: BudgetGap; review: PlanReview; onClose: () => void }) {
  const frequent = review.toPlan.filter((c) => c.categoryId === gap.categoryId && c.inBudget);
  const monthly = frequent.reduce((s, c) => s + c.monthly, 0);
  const [option, setOption] = useState<Option>(frequent.length > 0 ? "set-aside" : "raise");
  const [raised, setRaised] = useState(String(gap.usual));
  const { run, pending, error } = usePlanAction();
  const budgets: Record<Option, number> = { "set-aside": gap.budget + monthly, raise: Number(raised || 0), keep: gap.budget };
  const over = gap.months.filter((m) => m.spent > gap.budget).length;

  async function setAside() {
    const saved = await saveCostPlan(Object.fromEntries(frequent.map((c) => [c.key, c.suggested ?? { to: "new", newVault: PERIODIC_VAULT }])));
    if (saved.error) return saved;
    // The user just decided on this budget: don't ask again about the new one.
    const kept = await keepBudget(gap.categoryId);
    return { undo: [...(saved.undo ?? []), ...((kept.undo ?? []) as PlanUndo[])] };
  }
  const actions = {
    "set-aside": () => run(setAside, `Set aside for ${frequent.map((c) => c.name).join(", ")}`, onClose),
    raise: () => run(() => raiseBudget(gap.categoryId, budgets.raise), `${gap.name} budget raised`, onClose),
    keep: () => run(() => keepBudget(gap.categoryId), `${gap.name} budget kept`, onClose),
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${gap.name} budget`}
      description={
        <>
          Over in {over === gap.months.length ? "each" : over} of the last {gap.months.length} months. A usual month is <Money value={gap.usual} className="text-foreground" />.
        </>
      }
      onSubmit={(e) => {
        e.preventDefault();
        actions[option]();
      }}
      size="lg"
      footer={
        <FormFooter hint={error && <span className={TONE_CLASSES.danger.text}>{error}</span>}>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Not now
          </Button>
          <Button type="submit" disabled={pending}>
            {SUBMIT[option]}
          </Button>
        </FormFooter>
      }
    >
      <MonthBars gap={gap} />
      <div role="radiogroup" aria-label="What to do with the budget" className="flex flex-col gap-2">
        {frequent.length > 0 && (
          <OptionCard
            value="set-aside"
            selected={option === "set-aside"}
            title={`Set aside for ${frequent.map((c) => c.name).join(", ")}`}
            detail={
              <>
                Bought {cadencesLabel(frequent.map((c) => c.everyMonths))}. <Money value={monthly} /> a month into a vault.
              </>
            }
            budget={budgets["set-aside"]}
            onSelect={setOption}
          />
        )}
        <OptionCard value="raise" selected={option === "raise"} title="Raise the budget" detail="To your usual month" budget={budgets.raise} onSelect={setOption}>
          <div className="pt-3">
            <MoneyInput aria-label="New budget" value={raised} onValueChange={setRaised} disabled={pending} />
          </div>
        </OptionCard>
        <OptionCard value="keep" selected={option === "keep"} title="Keep it" detail="You won't be asked again unless the budget changes" budget={gap.budget} onSelect={setOption} />
      </div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span className="text-muted-foreground">Planned saving</span>
        <span>
          <BeforeAfter before={review.plannedToSave} after={review.plannedToSave - (budgets[option] - gap.budget)} />
        </span>
      </p>
    </FormDialog>
  );
}
