"use client";

import { useEffect, useRef, useState } from "react";
import { Money, SegmentedControl } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { putBackCost, saveCostPlan } from "@/lib/actions/cost-plan";
import { everyLabel, type LeftOutCost } from "@/lib/cost-candidates";
import { COSTS_SECTION_ID } from "@/lib/cost-plan-display";
import { TONE_CLASSES } from "@/lib/status";
import { PlannedCosts } from "./planned";
import { CandidateChanges, CandidateRows, useCandidateChoices, type PlanReview } from "./to-plan";
import { usePlanAction } from "./use-plan-action";

type Tab = "to-plan" | "planned" | "left-out";

function ToPlan({ review }: { review: PlanReview }) {
  const { choices, setChoices } = useCandidateChoices(review.toPlan);
  const { run, pending, error } = usePlanAction();
  if (review.toPlan.length === 0) return <p className="text-sm text-muted-foreground">Nothing new to plan. Costs that repeat in your history show up here.</p>;
  return (
    <div className="grid items-start gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <CandidateRows review={review} choices={choices} disabled={pending} onChange={setChoices} />
      <div className="flex flex-col gap-4">
        <CandidateChanges review={review} choices={choices} />
        {error && (
          <p role="alert" className={`text-sm ${TONE_CLASSES.danger.text}`}>
            {error}
          </p>
        )}
        <Button className="self-end max-sm:h-11 max-sm:self-stretch" disabled={pending || Object.keys(choices).length === 0} onClick={() => run(() => saveCostPlan(choices), "Plan saved", () => setChoices({}))}>
          {pending ? "Saving…" : "Save plan"}
        </Button>
      </div>
    </div>
  );
}

function LeftOut({ costs }: { costs: LeftOutCost[] }) {
  const { run, pending, error } = usePlanAction();
  if (costs.length === 0) return <p className="text-sm text-muted-foreground">Nothing left out.</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col">
        {costs.map((c) => (
          <li key={c.key} className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 py-2 first:border-t-0">
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">{c.name}</span>
              <span className="text-xs text-muted-foreground">
                <Money value={c.amount} /> · {everyLabel(c.everyMonths)}
              </span>
            </span>
            <Button variant="outline" className="max-sm:h-11" aria-label={`Put back ${c.name}`} disabled={pending} onClick={() => run(() => putBackCost(c.key), `${c.name} is back`)}>
              Put back
            </Button>
          </li>
        ))}
      </ul>
      {error && <p className={`text-sm ${TONE_CLASSES.danger.text}`}>{error}</p>}
      <p className="text-xs text-muted-foreground">They stay in your history and won&apos;t be suggested again.</p>
    </div>
  );
}

function TabLabel({ text, count }: { text: string; count: number }) {
  return (
    <>
      {text} <span className="font-normal text-muted-foreground">{count}</span>
    </>
  );
}

/** Blocks › Costs that come back (ADR-093): what's new, what's planned and what was left out, in one place. */
export function CostsSection({ review, today }: { review: PlanReview; today: Date }) {
  const planned = review.plan.costs.length + review.plan.payments.length;
  const [tab, setTab] = useState<Tab>(planned > 0 ? "planned" : "to-plan");
  const ref = useRef<HTMLElement>(null);
  // It streams in after the page, so the browser's own jump to the hash misses it.
  useEffect(() => {
    if (window.location.hash === `#${COSTS_SECTION_ID}`) ref.current?.scrollIntoView();
  }, []);
  if (planned + review.toPlan.length + review.leftOut.length === 0) return null;
  return (
    <section ref={ref} id={COSTS_SECTION_ID} aria-label="Costs that come back" className="flex scroll-mt-20 flex-col gap-5 rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-base font-semibold">Costs that come back</h2>
        <p className="text-xs text-muted-foreground">Covered by date, with what&apos;s left each month, the primas and any extra. No monthly percentage.</p>
      </div>
      <SegmentedControl
        ariaLabel="Costs that come back"
        value={tab}
        onChange={setTab}
        options={[
          { value: "to-plan", label: <TabLabel text="To plan" count={review.toPlan.length} /> },
          { value: "planned", label: <TabLabel text="Planned" count={planned} /> },
          { value: "left-out", label: <TabLabel text="Not planned" count={review.leftOut.length} /> },
        ]}
      />
      {tab === "to-plan" && <ToPlan review={review} />}
      {tab === "planned" && <PlannedCosts plan={review.plan} today={today} />}
      {tab === "left-out" && <LeftOut costs={review.leftOut} />}
    </section>
  );
}
