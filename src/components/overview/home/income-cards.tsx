"use client";

import { useState } from "react";
import { Money, SectionHeader, StatusChip } from "@/components/ds";
import { ApproveDialog } from "@/components/income/approve-dialog";
import { IncomeBreakdown } from "@/components/income/landing-view";
import { Button } from "@/components/ui/button";
import { IncomeSplitIcon } from "@/lib/icons";
import type { IncomeOccurrence } from "@/lib/income-display";
import type { LoadedCostPlan } from "@/lib/queries/cost-plan";
import type { IncomeScheduleRow } from "@/lib/queries/income";
import { Panel } from "./panel";

/** Income that landed and waits for its plan: approve it from Home. */
export function LandedSplitCard({ occurrence, schedule, costPlan }: { occurrence: IncomeOccurrence; schedule: IncomeScheduleRow; costPlan: LoadedCostPlan }) {
  const [open, setOpen] = useState(false);
  const landed = occurrence.actual ?? occurrence.expected;
  return (
    <Panel className="flex flex-col gap-4">
      <SectionHeader title={`${schedule.name} landed`} trailing={<StatusChip tone="positive">Ready to approve</StatusChip>} />
      <p className="text-sm text-muted-foreground">
        <Money value={landed} className="text-foreground" /> in {schedule.walletName}. Nothing moves until you approve.
      </p>
      <IncomeBreakdown occurrence={occurrence} schedule={schedule} amount={landed} plan={costPlan} />
      <Button className="self-start max-sm:h-11 max-sm:self-stretch" onClick={() => setOpen(true)}>
        <IncomeSplitIcon aria-hidden="true" />
        Review and approve
      </Button>
      {open && <ApproveDialog open onOpenChange={setOpen} occurrence={occurrence} schedule={schedule} costPlan={costPlan} />}
    </Panel>
  );
}
