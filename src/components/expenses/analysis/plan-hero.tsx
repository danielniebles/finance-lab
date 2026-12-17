import { Money, StatusChip } from "@/components/ds";
import { planVerdict, type PeriodPlan, type PlanSegmentKey } from "@/lib/block-plan";
import { BLOCK_META } from "@/lib/spending-blocks";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";

const SEGMENT: Record<PlanSegmentKey, { label: string; fill: string }> = {
  FIXED: { label: BLOCK_META.FIXED.label, fill: BLOCK_META.FIXED.dot },
  ESSENTIAL: { label: BLOCK_META.ESSENTIAL.label, fill: BLOCK_META.ESSENTIAL.dot },
  FLEXIBLE: { label: BLOCK_META.FLEXIBLE.label, fill: BLOCK_META.FLEXIBLE.dot },
  OUTSIDE: { label: "Outside the blocks", fill: "bg-border" },
  LEFT: { label: "Not spent yet", fill: TONE_CLASSES.positive.fill },
};

function Figure({ label, value, big }: { label: string; value: number; big?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Money value={value} className={big ? "text-4xl leading-none font-semibold" : "text-xl leading-tight text-muted-foreground"} />
    </div>
  );
}

function VerdictChip({ plan, open }: { plan: PeriodPlan; open: boolean }) {
  const verdict = planVerdict(plan);
  if (verdict.kind === "negative") {
    return (
      <StatusChip tone={verdict.tone}>
        Spending <Money value={-plan.onTrack} /> past income
      </StatusChip>
    );
  }
  return (
    <StatusChip tone={verdict.tone}>
      {open ? "On track to save" : "Saved"} <Money value={plan.onTrack} />
      {verdict.kind === "short" && (
        <>
          {" "}· <Money value={plan.short} /> short of plan
        </>
      )}
    </StatusChip>
  );
}

function IncomeBar({ plan }: { plan: PeriodPlan }) {
  const description = plan.segments.map((s) => `${SEGMENT[s.key].label} ${Math.round(s.percent)}%`).join(", ");
  return (
    <div className="flex flex-col gap-2.5">
      <div role="img" aria-label={`Income by block: ${description}.`} className="flex h-7 gap-0.5 overflow-hidden rounded-lg bg-meter-track">
        {plan.segments.map((s) => (
          <span key={s.key} className={cn("h-full", SEGMENT[s.key].fill, s.key === "LEFT" && "opacity-40")} style={{ width: `${s.percent}%` }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
        {plan.segments.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2 rounded-sm", SEGMENT[s.key].fill)} />
            {SEGMENT[s.key].label} <Money value={s.amount} className="text-foreground" />
          </span>
        ))}
      </div>
    </div>
  );
}

// Blocks view hero (ADR-082): the income, what the budget plans to save, and
// one bar splitting the income into the blocks and what's not spent yet.
export function PlanHero({ plan, daysLeft }: { plan: PeriodPlan; daysLeft: number | null }) {
  const open = daysLeft !== null;
  return (
    <section aria-label="This period's plan" className="surface-glow flex flex-col gap-5 rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-heading text-xs font-semibold tracking-wider text-muted-foreground uppercase">This period&apos;s plan</h2>
        <span className="text-xs text-muted-foreground">
          Income received <Money value={plan.income} className="text-foreground" />
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
        <Figure label="Income minus spending" value={plan.incomeLeft} big />
        <Figure label="Planned to save" value={plan.planned} />
        {open && <Figure label={`Still budgeted, ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`} value={plan.stillBudgeted} />}
        <VerdictChip plan={plan} open={open} />
      </div>
      <IncomeBar plan={plan} />
    </section>
  );
}
