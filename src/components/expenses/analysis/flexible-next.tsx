import { Meter, Money, StatusChip } from "@/components/ds";
import type { CardLanding, FlexibleNext } from "@/lib/block-plan";
import { MONTH_NAMES } from "@/lib/format";
import { toneForBudgetUsed } from "@/lib/status";
import { cn } from "@/lib/utils";

function closingLabel(c: CardLanding): string {
  if (c.state === "today") return "closes today";
  return `${c.state === "closed" ? "closed" : "closes"} ${c.day}`;
}

function CardCutoffs({ cards }: { cards: CardLanding[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-muted/40 px-4 py-3.5">
      <span className="font-heading text-xs font-semibold tracking-wider text-muted-foreground uppercase">Bought on card today lands in</span>
      <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-2 text-sm">
        {cards.map((c) => (
          <li key={c.name} className="contents">
            <span className="truncate">{c.name}</span>
            <span className="text-xs text-muted-foreground">{closingLabel(c)}</span>
            <StatusChip tone="neutral">{MONTH_NAMES[c.month - 1]}</StatusChip>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EndingLine({ next, endingBy }: { next: FlexibleNext; endingBy: string }) {
  const { names } = next.ending;
  const shown = names.length > 2 ? `${names.slice(0, 2).join(", ")}…` : names.join(", ");
  return (
    <div className="contents">
      <dt className="truncate text-muted-foreground">
        Ending by {endingBy} · {shown}
      </dt>
      <dd className="text-right">
        −<Money value={next.ending.monthly} tone="positive" /> <span className="text-muted-foreground">/ mo</span>
      </dd>
    </div>
  );
}

// Blocks view (ADR-082): card installments already due next period, against
// the Flexible budget they come out of, and where a card purchase today lands.
export function FlexibleNextCard({
  next,
  month,
  endingBy,
  cards,
}: {
  next: FlexibleNext;
  /** The next period's month (1–12). */
  month: number;
  endingBy: string;
  /** Only while the shown period is the running one. */
  cards: CardLanding[];
}) {
  const name = MONTH_NAMES[month - 1];
  return (
    <section aria-label="Flexible next period" className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-xs font-semibold tracking-wider text-muted-foreground uppercase">Flexible · next period</h2>
        <span className="text-xs text-muted-foreground">{name}</span>
      </div>
      <div className={cn("grid items-start gap-x-12 gap-y-4", cards.length > 0 && "lg:grid-cols-2")}>
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <span className="text-muted-foreground">Already committed</span>
              <Money value={next.committed} className="text-xl font-semibold" />
            </div>
            <Meter label="Flexible budget already committed next period" value={next.committed} max={next.budget || 1} tone={toneForBudgetUsed(next.percent)} />
            <span className="text-xs text-muted-foreground">
              {Math.round(next.percent)}% of <Money value={next.budget} /> · {name} starts with <Money value={next.free} className="text-foreground" /> free
            </span>
          </div>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 border-t border-border/60 pt-3 text-sm">
            <dt className="text-muted-foreground">Running installments · {next.running}</dt>
            <dd className="text-right">
              <Money value={next.committed} />
            </dd>
            {next.ending.names.length > 0 && <EndingLine next={next} endingBy={endingBy} />}
          </dl>
          <p className="text-xs text-muted-foreground">When an installment ends, its amount stays in Flexible unless you move it.</p>
        </div>
        {cards.length > 0 && <CardCutoffs cards={cards} />}
      </div>
    </section>
  );
}
