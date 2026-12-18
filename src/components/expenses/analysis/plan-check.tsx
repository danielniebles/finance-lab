import { Money } from "@/components/ds";
import type { PlanCheck, PlanCheckStep, PlanPart } from "@/lib/block-plan";
import { MONTH_NAMES } from "@/lib/format";
import type { SafeToSpendResult } from "@/lib/queries/safe-to-spend";
import { COMMITMENT_LABELS, namesSummary, shortDayLabel } from "@/lib/safe-to-spend-display";
import { BLOCK_META } from "@/lib/spending-blocks";
import { toneForSafeToSpend } from "@/lib/status";
import { cn } from "@/lib/utils";

const LABEL = "font-heading text-xs font-semibold tracking-wider text-muted-foreground uppercase";

const PART_LABEL: Record<PlanPart["key"], string> = {
  flexible: "Flexible left",
  essentials: "Essentials over",
  fixed: "Fixed over",
  rest: "Other categories",
};
const PART_DOT: Partial<Record<PlanPart["key"], string>> = {
  flexible: BLOCK_META.FLEXIBLE.dot,
  essentials: BLOCK_META.ESSENTIAL.dot,
  fixed: BLOCK_META.FIXED.dot,
};

function stepLabel(s: PlanCheckStep, month: string): string {
  if (s.key === "opening") return `Started ${month} at`;
  if (s.key === "other") return "Other wallets, income vs plan, timing";
  return COMMITMENT_LABELS[s.key];
}

function Line({
  label,
  sub,
  value,
  indent,
}: {
  label: React.ReactNode;
  sub?: React.ReactNode;
  value: React.ReactNode;
  indent?: boolean;
}) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 border-b border-border/60 py-2.5", indent && "pl-4")}>
      <span className="flex min-w-0 items-center gap-2 text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
      {sub && <span className="col-span-2 text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
}

function Signed({ value, strong }: { value: number; strong?: boolean }) {
  return (
    <Money
      value={value}
      tone={value > 0 && !strong ? "positive" : undefined}
      className={strong ? "font-semibold text-foreground" : value > 0 ? undefined : "text-muted-foreground"}
    />
  );
}

function Column({ title, sub, children, safe }: { title: string; sub: string; children: React.ReactNode; safe: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col text-sm">
      <span className={LABEL}>{title}</span>
      <span className="pb-1 text-xs text-muted-foreground">{sub}</span>
      {children}
      <div className="mt-auto grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 pt-3">
        <span className="font-semibold">Safe to spend</span>
        {safe}
      </div>
    </div>
  );
}

function MoneyColumn({ data, safe }: { data: SafeToSpendResult; safe: React.ReactNode }) {
  return (
    <Column title="The money" sub="As on Home" safe={safe}>
      <Line label={`In ${data.spendingWalletNames.join(", ") || "spending wallets"} now`} value={<Signed value={data.base} strong />} />
      {data.incomingTotal > 0 && (
        <Line
          label="Income still expected"
          sub={namesSummary(data.incoming.map((f) => f.name), 2)}
          value={<Signed value={data.incomingTotal} />}
        />
      )}
      {data.groups.map((g) => (
        <Line key={g.kind} label={COMMITMENT_LABELS[g.kind]} sub={namesSummary(g.names)} value={<Signed value={-g.total} />} />
      ))}
    </Column>
  );
}

function PlanColumn({ check, month, safe }: { check: PlanCheck; month: string; safe: React.ReactNode }) {
  return (
    <Column title="The plan" sub="As in Categories" safe={safe}>
      <Line label={check.left >= 0 ? "Left in budget" : "Over budget"} value={<Signed value={check.left} strong />} />
      {check.parts.map((p) => (
        <Line
          key={p.key}
          indent
          label={
            <>
              <span aria-hidden className={cn("size-2 shrink-0 rounded-sm", PART_DOT[p.key] ?? "bg-border")} />
              {PART_LABEL[p.key]}
            </>
          }
          sub={p.names.length > 0 ? <span className="pl-4">{namesSummary(p.names, 2)}</span> : undefined}
          value={<Money value={p.amount} className="text-muted-foreground" />}
        />
      ))}
      {check.steps.map((s) => (
        <Line
          key={s.key}
          label={stepLabel(s, month)}
          sub={s.names.length > 0 ? namesSummary(s.names) : undefined}
          value={<Signed value={s.amount} />}
        />
      ))}
    </Column>
  );
}

// Blocks view (ADR-083): two routes to Safe to spend — the wallet's money minus
// what this period holds back (as on Home), and Categories' "Left in budget"
// plus what the period started with. Running period only.
export function PlanCheckCard({ data, check, month }: { data: SafeToSpendResult; check: PlanCheck; month: number }) {
  const name = MONTH_NAMES[month - 1];
  const { tone } = toneForSafeToSpend(data.state);
  const safe = <Money value={check.safe} tone={tone} className="text-xl font-semibold" />;
  return (
    <section aria-label="From the plan to Safe to spend" className="flex flex-col gap-5 rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-base font-semibold">From the plan to Safe to spend</h2>
          <p className="text-xs text-muted-foreground">
            Two routes to the same figure: what the wallet holds minus what this period still holds back, and what&apos;s
            left in budget plus what {name} started with.
          </p>
        </div>
        <span className="text-xs text-muted-foreground">
          Until payday · {shortDayLabel(data.periodEnd)} · {data.daysLeft} {data.daysLeft === 1 ? "day" : "days"}
        </span>
      </div>
      <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
        <MoneyColumn data={data} safe={safe} />
        <PlanColumn check={check} month={name} safe={safe} />
      </div>
    </section>
  );
}
