import { Money, SectionHeader } from "@/components/ds";
import { COMING_UP_DAYS, type ComingUpItem } from "@/lib/home-plan";
import { shortDayLabel } from "@/lib/safe-to-spend-display";
import { DetailText } from "./detail-text";
import { Panel } from "./panel";

function DateTile({ date }: { date: Date }) {
  const [month, day] = shortDayLabel(date).split(" ");
  return (
    <time dateTime={date.toISOString().slice(0, 10)} className="flex size-11 flex-col items-center justify-center rounded-lg bg-muted leading-tight">
      <span className="text-xs text-muted-foreground">{month}</span>
      <span className="font-mono text-sm font-semibold tabular-nums">{day}</span>
    </time>
  );
}

function Row({ item }: { item: ComingUpItem }) {
  return (
    <li className="grid min-h-16 grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 py-2.5 first:border-t-0">
      <DateTile date={item.date} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{item.title}</span>
        <span className="text-xs leading-relaxed text-muted-foreground">
          <DetailText parts={item.detail} />
          {item.short > 0 && (
            <>
              <Money value={item.short} tone="caution" /> short
            </>
          )}
        </span>
      </span>
      <Money value={item.amount} signed tone={item.amount > 0 ? "positive" : undefined} className="text-sm font-medium" />
    </li>
  );
}

/** Home: what the next 30 days bring in and take out (ADR-093). */
export function ComingUpCard({ data }: { data: { items: ComingUpItem[]; in: number; out: number } }) {
  if (data.items.length === 0) return null;
  return (
    <Panel className="flex flex-col gap-2">
      <SectionHeader title="Coming up" trailing={<span className="text-xs text-muted-foreground">Next {COMING_UP_DAYS} days</span>} />
      <ul className="flex flex-col">
        {data.items.map((i) => (
          <Row key={i.key} item={i} />
        ))}
      </ul>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-border pt-3 text-sm text-muted-foreground">
        <span>
          In <Money value={data.in} className="font-medium text-foreground" />
        </span>
        <span>
          Out <Money value={data.out} className="font-medium text-foreground" />
        </span>
      </div>
    </Panel>
  );
}
