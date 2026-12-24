"use client";

import { FormDialog, FormFooter, TextLink } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { saveCostPlan } from "@/lib/actions/cost-plan";
import { changesLabel } from "@/lib/cost-plan-display";
import { TONE_CLASSES } from "@/lib/status";
import { CandidateChanges, CandidateRows, useCandidateChoices, type PlanReview } from "./to-plan";
import { usePlanAction } from "./use-plan-action";

/** Home's review of new costs: the same rows and the same save as Blocks. It saves only the chosen ones. */
export function PlanCostsDialog({ review, planHref, onClose }: { review: PlanReview; planHref: string; onClose: () => void }) {
  const { choices, setChoices, chosen } = useCandidateChoices(review.toPlan);
  const { run, pending, error } = usePlanAction();
  const n = review.toPlan.length;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (chosen > 0) run(() => saveCostPlan(choices), `${changesLabel(chosen)} saved`, onClose);
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${n} ${n === 1 ? "cost that comes" : "costs that come"} back`}
      description="Choose the ones you've decided. The rest wait here."
      onSubmit={submit}
      size="lg"
      footer={
        <FormFooter hint={error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : <TextLink href={planHref}>See the whole plan</TextLink>}>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Not now
          </Button>
          <Button type="submit" disabled={pending || chosen === 0}>
            {pending ? "Saving…" : chosen === 0 ? "Save" : `Save ${changesLabel(chosen)}`}
          </Button>
        </FormFooter>
      }
    >
      <CandidateRows review={review} choices={choices} disabled={pending} onChange={setChoices} />
      <CandidateChanges review={review} choices={choices} />
    </FormDialog>
  );
}
