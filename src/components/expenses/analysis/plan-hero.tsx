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

function Figure({ label, value, big, sub }: { label: string; value: number; big?: boolean; sub?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Money value={value} className={big ? "text-4xl leading-none font-semibold" : "text-xl leading-tight text-muted-foreground"} />
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
}

function AllOfIt({ plan }: { plan: PeriodPlan }) {
  return (
    <span className="text-xs text-muted-foreground">
      {plan.onTrack >= 0 ? (
        <>
          All of it saves <Money value={plan.onTrack} />
        </>
      ) : (
        <>
          All of it spends <Money value={-plan.onTrack} /> past income
        </>
      )}
      {plan.short > 0 && (
        <>
          {" "}· <Money value={plan.short} /> short of plan
        </>
      )}
    </span>
  );
}

function VerdictChip({ plan, open, safe }: { plan: PeriodPlan; open: boolean; safe: number | null }) {
  const verdict = planVerdict(plan, open ? safe : null);
  if (verdict.kind === "keep-plan" || verdict.kind === "past-plan") {
    return (
      <div className="flex flex-col gap-1">
        <StatusChip tone={verdict.tone}>
          {verdict.kind === "keep-plan" ? (
            <>
              Spend up to <Money value={safe ?? 0} /> to keep the plan
            </>
          ) : (
            <>
              <Money value={-(safe ?? 0)} /> past the plan already
            </>
          )}
        </StatusChip>
        <AllOfIt plan={plan} />
      </div>
    );
  }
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
export function PlanHero({ plan, daysLeft, safe = null }: { plan: PeriodPlan; daysLeft: number | null; safe?: number | null }) {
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
        {open && (
          <Figure
            label={`Still budgeted, ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`}
            value={plan.stillBudgeted}
            sub={
              safe !== null && (
                <>
                  Spendable <Money value={Math.max(safe, 0)} className="text-foreground" /> · Safe to spend
                </>
              )
            }
          />
        )}
        <VerdictChip plan={plan} open={open} safe={safe} />
      </div>
      <IncomeBar plan={plan} />
    </section>
  );
}
