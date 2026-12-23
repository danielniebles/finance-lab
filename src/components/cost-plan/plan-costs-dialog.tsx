"use client";

import { FormDialog, FormFooter, TextLink } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { saveCostPlan } from "@/lib/actions/cost-plan";
import { cadencesLabel } from "@/lib/cost-plan-display";
import { TONE_CLASSES } from "@/lib/status";
import { CandidateChanges, CandidateRows, useCandidateChoices, type PlanReview } from "./to-plan";
import { usePlanAction } from "./use-plan-action";

function capitalized(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Home's review of new costs: the same rows and the same save as Blocks. Nothing is created before Save. */
export function PlanCostsDialog({ review, planHref, onClose }: { review: PlanReview; planHref: string; onClose: () => void }) {
  const { choices, setChoices } = useCandidateChoices(review.toPlan);
  const { run, pending, error } = usePlanAction();
  const n = review.toPlan.length;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(() => saveCostPlan(choices), "Plan saved", onClose);
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${n} ${n === 1 ? "cost that comes" : "costs that come"} back`}
      description={`${capitalized(cadencesLabel(review.toPlan.map((c) => c.everyMonths)))}. Choose where each one is paid from.`}
      onSubmit={submit}
      size="lg"
      footer={
        <FormFooter hint={error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : <TextLink href={planHref}>See the whole plan</TextLink>}>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Not now
          </Button>
          <Button type="submit" disabled={pending || Object.keys(choices).length === 0}>
            {pending ? "Saving…" : "Save plan"}
          </Button>
        </FormFooter>
      }
    >
      <CandidateRows review={review} choices={choices} disabled={pending} onChange={setChoices} />
      <CandidateChanges review={review} choices={choices} />
    </FormDialog>
  );
}
