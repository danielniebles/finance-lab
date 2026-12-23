"use client";

import { useState } from "react";
import { Money } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { saveCostPlan } from "@/lib/actions/cost-plan";
import { changedChoices, choiceOptions, outcomeChange, plannedGroups, type PlannedGroup } from "@/lib/cost-plan-display";
import type { CostPlan, PlanChoices } from "@/lib/cost-plan";
import { MONTH_NAMES } from "@/lib/format";
import { TONE_CLASSES } from "@/lib/status";
import { BeforeAfter, ChangeLine, ChangesPanel, ChoiceRow } from "./choice-row";
import { usePlanAction } from "./use-plan-action";

type Edit = { plan: CostPlan; choices: PlanChoices; pending: boolean; onChange: (choices: PlanChoices) => void };

function Group({ group, plan, choices, pending, onChange }: Edit & { group: PlannedGroup }) {
  const changed = changedChoices(plan, choices);
  return (
    <section aria-label={group.title} className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 pb-1 text-xs text-muted-foreground">
        <h3 className="font-semibold">{group.title}</h3>
        <span>
          {group.saved !== null && (
            <>
              <Money value={group.saved} /> of{" "}
            </>
          )}
          <Money value={group.total} />
        </span>
      </div>
      <ul className="flex flex-col">
        {group.rows.map((row) => (
          <ChoiceRow
            key={row.key}
            name={row.name}
            amount={row.amount}
            when={row.when}
            saved={row.saved}
            warning={row.warning}
            choice={choices[row.key] ?? row.current}
            options={choiceOptions(plan.vaults, row.everyMonths, plan.primas.length > 0)}
            changed={row.key in changed}
            disabled={pending}
            onChange={(choice) => onChange({ ...choices, [row.key]: choice })}
          />
        ))}
      </ul>
    </section>
  );
}

function Changes({ plan, changed, today }: { plan: CostPlan; changed: PlanChoices; today: Date }) {
  const outcome = outcomeChange(plan, changed, today);
  if (!outcome) return null;
  const month = MONTH_NAMES[outcome.before.dueOn.getUTCMonth()];
  const touchesBudget = plan.costs.some((c) => c.inBudget && ["skip", "prima"].includes(changed[`cost:${c.id}`]?.to));
  return (
    <ChangesPanel note={touchesBudget ? "What you take out also leaves its category's budget." : "Your monthly budgets don't change."}>
      <div className="grid gap-x-12 gap-y-1.5 lg:grid-cols-2">
        <ChangeLine label={`Set aside in ${month}`}>
          <BeforeAfter before={outcome.before.setAside} after={outcome.after.setAside} />
        </ChangeLine>
        <ChangeLine label="Stays in savings">
          <BeforeAfter before={outcome.before.stays} after={outcome.after.stays} />
        </ChangeLine>
      </div>
    </ChangesPanel>
  );
}

/** The Planned tab: every cost by date, and where each one is paid from. */
export function PlannedCosts({ plan, today }: { plan: CostPlan; today: Date }) {
  const [choices, setChoices] = useState<PlanChoices>({});
  const { run, pending, error } = usePlanAction();
  const groups = plannedGroups(plan, today);
  const changed = changedChoices(plan, choices);
  const n = Object.keys(changed).length;
  if (groups.length === 0) return <p className="text-sm text-muted-foreground">Nothing planned yet.</p>;
  // Two columns, reading down each: this half year and its payments, then the rest.
  const left = groups.filter((g) => g.key === "now" || g.key === "prima" || g.key === "monthly");
  const right = groups.filter((g) => !left.includes(g));
  const edit = { plan, choices, pending, onChange: setChoices };
  return (
    <div className="flex flex-col gap-5">
      <div className="grid items-start gap-x-12 gap-y-6 lg:grid-cols-2">
        {[left, right].map((column, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-6 empty:hidden">
            {column.map((g) => (
              <Group key={g.key} group={g} {...edit} />
            ))}
          </div>
        ))}
      </div>
      {n > 0 && (
        <>
          <Changes plan={plan} changed={changed} today={today} />
          <div className="flex flex-wrap items-center justify-end gap-2 max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1">
            {error && (
              <p role="alert" className={`w-full text-sm sm:mr-auto sm:w-auto ${TONE_CLASSES.danger.text}`}>
                {error}
              </p>
            )}
            <Button variant="outline" disabled={pending} onClick={() => setChoices({})}>
              Cancel
            </Button>
            <Button disabled={pending} onClick={() => run(() => saveCostPlan(changed), "Plan saved", () => setChoices({}))}>
              {pending ? "Saving…" : `Save ${n} ${n === 1 ? "change" : "changes"}`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
