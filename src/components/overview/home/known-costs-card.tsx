"use client";

import Link from "next/link";
import { Meter, Money, StatusChip } from "@/components/ds";
import { buttonVariants } from "@/components/ui/button";
import { horizonLabel } from "@/lib/cost-plan-display";
import type { KnownCosts } from "@/lib/queries/home";
import { shortDayLabel } from "@/lib/safe-to-spend-display";
import { TONE_CLASSES, toneForCostPace } from "@/lib/status";
import { cn } from "@/lib/utils";
import { Panel } from "./panel";

/** A month's pace is a guide, so it reads in round numbers. */
function rounded(amount: number): number {
  return Math.ceil(amount / 10_000) * 10_000;
}

function Reading({ data }: { data: KnownCosts }) {
  if (data.missing < 1) return <>All of it is saved.</>;
  return (
    <>
      <Money value={data.saved} /> of <Money value={data.total} /> saved · about <Money value={rounded(data.pace.monthly)} /> a month gets you there
    </>
  );
}

/** Costs due before the next prima (ADR-093): what's saved, and a warning only when the rest no longer fits. */
export function KnownCostsCard({ data, planHref }: { data: KnownCosts; planHref: string }) {
  if (data.total <= 0) return null;
  const { firstShort, onTrack } = data.pace;
  const status = toneForCostPace(onTrack);
  const until = horizonLabel(data.horizons.next, data.horizons.hasPrima);
  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-sm font-medium">Known costs until {until}</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            <Reading data={data} />
          </p>
          {firstShort && (
            <p className={cn("text-xs leading-relaxed", TONE_CLASSES.caution.text)}>
              {firstShort.cost.name}, due {shortDayLabel(firstShort.dueOn)}, needs more than a usual month leaves.
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between">
          <StatusChip tone={status.tone}>{status.label}</StatusChip>
          <Link href={planHref} className={cn(buttonVariants({ variant: "outline" }), "max-sm:h-11")}>
            See plan
          </Link>
        </div>
      </div>
      <Meter label={`Saved for known costs until ${until}`} value={data.saved} max={data.total} tone={status.tone} />
    </Panel>
  );
}
