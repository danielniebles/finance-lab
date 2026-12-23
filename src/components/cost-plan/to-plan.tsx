"use client";

import { useState } from "react";
import { Money } from "@/components/ds";
import { candidateEffect, everyLabel, type CandidateEffect, type CostCandidate } from "@/lib/cost-candidates";
import { choiceOptions, monthYearLabel } from "@/lib/cost-plan-display";
import type { PlanChoices } from "@/lib/cost-plan";
import type { CostReview } from "@/lib/queries/cost-plan";
import { BeforeAfter, ChangeLine, ChangesPanel, ChoiceRow } from "./choice-row";

/** What the to-plan rows need, on Home and in Blocks alike. */
export type PlanReview = CostReview & { plannedToSave: number };

/** The choices for costs found and not planned, starting from the suggested ones. */
export function useCandidateChoices(candidates: CostCandidate[]) {
  const [edited, setEdited] = useState<PlanChoices>({});
  const choices: PlanChoices = Object.fromEntries(
    candidates.flatMap((c) => {
      const choice = edited[c.key] ?? c.suggested;
      return choice ? [[c.key, choice]] : [];
    }),
  );
  return { choices, setChoices: setEdited };
}

export function CandidateRows({
  review,
  choices,
  disabled,
  onChange,
}: {
  review: PlanReview;
  choices: PlanChoices;
  disabled: boolean;
  onChange: (choices: PlanChoices) => void;
}) {
  const { plan, toPlan } = review;
  return (
    <ul className="flex flex-col">
      {toPlan.map((c) => (
        <ChoiceRow
          key={c.key}
          name={c.name}
          amount={c.amount}
          when={`${everyLabel(c.everyMonths)} · ${monthYearLabel(c.nextOn)}`}
          choice={choices[c.key] ?? null}
          options={choiceOptions(plan.vaults, c.everyMonths, plan.primas.length > 0)}
          disabled={disabled}
          onChange={(choice) => onChange({ ...choices, [c.key]: choice })}
        />
      ))}
    </ul>
  );
}

function effectNote(candidates: CostCandidate[], effect: CandidateEffect): string {
  if (effect.budgets.length === 0) return "Covered by date, so your monthly budgets don't change.";
  const alsoByDate = candidates.some((c) => !c.inBudget);
  return `Bought every few months, so they come out of each salary and their budgets hold them.${alsoByDate ? " The yearly ones are covered by date." : ""}`;
}

export function CandidateChanges({ review, choices }: { review: PlanReview; choices: PlanChoices }) {
  if (Object.keys(choices).length === 0) return null;
  const effect = candidateEffect(review.toPlan, choices, review.budgets, review.plannedToSave);
  const created = effect.newVaults.filter((name) => !review.plan.vaults.some((v) => v.name === name));
  return (
    <ChangesPanel note={effectNote(review.toPlan, effect)}>
      {created.length > 0 && <ChangeLine label={created.length === 1 ? "Creates the vault" : "Creates the vaults"}>{created.join(", ")}</ChangeLine>}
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
