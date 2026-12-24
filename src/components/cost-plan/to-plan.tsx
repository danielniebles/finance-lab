"use client";

import { useState } from "react";
import { INLINE_LINK_CLASSES, Money } from "@/components/ds";
import { candidateEffect, destinations, everyLabel, everyShort, vaultLabel, withSuggestions, type CandidateEffect, type CostCandidate } from "@/lib/cost-candidates";
import { choiceOptions, monthShort, monthYearLabel, shortList } from "@/lib/cost-plan-display";
import type { PlanChoice, PlanChoices } from "@/lib/cost-plan";
import type { CostReview } from "@/lib/queries/cost-plan";
import { cn } from "@/lib/utils";
import { BeforeAfter, ChangeLine, ChangesPanel, ChoiceRow } from "./choice-row";

/** What the to-plan rows need, on Home and in Blocks alike. */
export type PlanReview = CostReview & { plannedToSave: number };

/** What the user chose for the costs found and not planned. It starts empty: a save only takes what they chose. */
export function useCandidateChoices(candidates: CostCandidate[]) {
  const [edited, setChoices] = useState<PlanChoices>({});
  // A saved cost leaves the list; its choice goes with it.
  const listed = new Set(candidates.map((c) => c.key));
  const choices: PlanChoices = Object.fromEntries(Object.entries(edited).filter(([key]) => listed.has(key)));
  return { choices, setChoices, chosen: Object.keys(choices).length };
}

type RowsProps = { review: PlanReview; choices: PlanChoices; disabled: boolean; onChange: (choices: PlanChoices) => void };

function When({ cost }: { cost: CostCandidate }) {
  return (
    <>
      <span className="sm:hidden">
        {everyShort(cost.everyMonths)} · {monthShort(cost.nextOn)}
      </span>
      <span className="max-sm:hidden">
        {everyLabel(cost.everyMonths)} · {monthYearLabel(cost.nextOn)}
      </span>
    </>
  );
}

function CandidateRow({ cost, review: { plan }, choices, disabled, onChange }: RowsProps & { cost: CostCandidate }) {
  const { key, suggested } = cost;
  const choose = (choice: PlanChoice) => onChange({ ...choices, [key]: choice });
  const label = suggested && vaultLabel(suggested, plan.vaults);
  return (
    <ChoiceRow
      name={cost.name}
      amount={cost.amount}
      when={<When cost={cost} />}
      choice={choices[key] ?? null}
      options={choiceOptions(plan.vaults, cost.everyMonths, plan.primas.length > 0)}
      changed={key in choices}
      suggestion={label ? { label, onUse: () => choose(suggested) } : null}
      disabled={disabled}
      // "New vault…" starts with the suggested name, when there's one.
      onChange={(choice) => choose({ ...choice, newVault: choice.newVault ?? suggested?.newVault })}
      onClear={() => onChange(Object.fromEntries(Object.entries(choices).filter(([k]) => k !== key)))}
    />
  );
}

/** The costs to plan, soonest first. `columns` reads down two columns where there's room. */
export function CandidateRows({ columns = false, ...props }: RowsProps & { columns?: boolean }) {
  const { review, choices, disabled, onChange } = props;
  const { toPlan } = review;
  const filled = withSuggestions(toPlan, choices);
  const half = columns ? Math.ceil(toPlan.length / 2) : toPlan.length;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 text-xs text-muted-foreground">
        <span className="max-sm:hidden">Soonest first. Only what you choose gets saved.</span>
        {Object.keys(filled).length > Object.keys(choices).length && (
          <button type="button" disabled={disabled} onClick={() => onChange(filled)} className={cn(INLINE_LINK_CLASSES, "min-h-6 max-sm:min-h-11")}>
            Use all suggestions
          </button>
        )}
      </div>
      <div className={cn("grid items-start gap-x-12", columns && "lg:grid-cols-2")}>
        {[toPlan.slice(0, half), toPlan.slice(half)].map((column, i) => (
          <ul key={i} className={cn("flex min-w-0 flex-col empty:hidden", i > 0 && "max-lg:[&>li:first-child]:border-t")}>
            {column.map((c) => (
              <CandidateRow key={c.key} cost={c} {...props} />
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

function effectNote(candidates: CostCandidate[], choices: PlanChoices, effect: CandidateEffect): string {
  if (effect.budgets.length === 0) return "Your monthly budgets don't change.";
  const alsoByDate = candidates.some((c) => !c.inBudget && c.key in choices && choices[c.key].to !== "skip");
  return `Bought every few months, so they come out of each salary and their budgets hold them.${alsoByDate ? " The yearly ones are covered by date." : ""}`;
}

/** What saving the chosen costs does; nothing until one is chosen. */
export function CandidateChanges({ review, choices, columns = false }: { review: PlanReview; choices: PlanChoices; columns?: boolean }) {
  if (Object.keys(choices).length === 0) return null;
  const effect = candidateEffect(review.toPlan, choices, review.budgets, review.plannedToSave);
  return (
    <ChangesPanel note={effectNote(review.toPlan, choices, effect)} columns={columns}>
      {destinations(review.toPlan, choices, review.plan.vaults).map((d) => (
        <ChangeLine key={d.label} label={d.label}>
          {shortList(d.names)}
        </ChangeLine>
      ))}
      {effect.monthly > 0 && (
        <ChangeLine label="Into vaults each month">
          <Money value={effect.monthly} signed />
        </ChangeLine>
      )}
      {effect.budgets.map((b) => (
        <ChangeLine key={b.categoryId} label={`${b.category} budget`}>
          <BeforeAfter before={b.before} after={b.after} />
        </ChangeLine>
      ))}
      {effect.monthly > 0 && (
        <ChangeLine label="Planned saving">
          <BeforeAfter before={effect.savingBefore} after={effect.savingAfter} />
        </ChangeLine>
      )}
    </ChangesPanel>
  );
}
