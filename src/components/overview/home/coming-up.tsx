"use client";

import { useState } from "react";
import { Money, SectionHeader } from "@/components/ds";
import { COMING_UP_DAYS, MONTH_ITEM, type ComingUp, type ComingUpItem } from "@/lib/home-plan";
import { ChevronRightIcon } from "@/lib/icons";
import { shortDayLabel } from "@/lib/safe-to-spend-display";
import { DetailText } from "./detail-text";
import { MonthDialog } from "./month-dialog";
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

/** The month that opens: only the user's part counts, and the row opens what it's made of. */
function MonthRow({ item, debtors, onOpen }: { item: ComingUpItem; debtors: number; onOpen: () => void }) {
  return (
    <li className="border-t border-border/60 py-1 first:border-t-0">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        // Phones: the amount shares the title's line, so the detail gets the full width. Wider: centred like the other rows.
        className="-mx-2 grid min-h-14 w-[calc(100%+1rem)] grid-cols-[2.75rem_minmax(0,1fr)_auto] content-center items-center gap-x-3 gap-y-0.5 rounded-lg px-2 py-1.5 text-left text-sm font-medium transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="row-span-2">
          <DateTile date={item.date} />
        </span>
        <span className="truncate">{item.title}</span>
        <span className="flex items-center gap-1 sm:row-span-2">
          <Money value={item.amount} signed />
          <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
        </span>
        <span className="flex flex-col gap-0.5 text-xs leading-relaxed font-normal text-muted-foreground max-sm:col-span-2">
          <span>
            <DetailText parts={item.detail} />
          </span>
          {debtors > 0 && (
            <span>
              For debtors <Money value={debtors} />, not counted
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** Home: what the next 30 days bring in and take out (ADR-093, ADR-095). */
export function ComingUpCard({ data }: { data: ComingUp }) {
  const [open, setOpen] = useState(false);
  if (data.items.length === 0) return null;
  return (
    <Panel className="flex flex-col gap-2">
      <SectionHeader title="Coming up" trailing={<span className="text-xs text-muted-foreground">Next {COMING_UP_DAYS} days</span>} />
      <ul className="flex flex-col">
        {data.items.map((i) =>
          i.key === MONTH_ITEM ? <MonthRow key={i.key} item={i} debtors={data.month.totals.debtors} onOpen={() => setOpen(true)} /> : <Row key={i.key} item={i} />,
        )}
      </ul>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-border pt-3 text-sm text-muted-foreground">
        <span>
          In <Money value={data.in} className="font-medium text-foreground" />
        </span>
        <span>
          Out <Money value={data.out} className="font-medium text-foreground" />
        </span>
      </div>
      {open && <MonthDialog data={data.month} onClose={() => setOpen(false)} />}
    </Panel>
  );
}
