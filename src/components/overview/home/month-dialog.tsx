"use client";

import Link from "next/link";
import { FormDialog, FormFooter, Money, TextLink } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { MONTH_NAMES } from "@/lib/format";
import type { MonthDetail, MonthLine } from "@/lib/home-plan";
import { shortDayLabel } from "@/lib/safe-to-spend-display";
import { cn } from "@/lib/utils";

function Lines({ title, total, lines, note, quiet = false }: { title: string; total: number; lines: MonthLine[]; note?: string; quiet?: boolean }) {
  if (lines.length === 0) return null;
  return (
    <section aria-label={title} className="flex min-w-0 flex-col">
      <div className="flex items-baseline justify-between gap-3 border-b border-border pb-1.5 text-sm">
        <h3 className="font-heading font-semibold">{title}</h3>
        <Money value={total} className={cn("font-semibold", quiet && "text-muted-foreground")} />
      </div>
      {note && <p className="pt-2 text-xs leading-relaxed text-muted-foreground">{note}</p>}
      <ul className="flex flex-col text-sm">
        {lines.map((l) => (
          <li key={l.key} className="flex items-baseline justify-between gap-3 border-t border-border/60 py-1.5 first:border-t-0">
            <span className="min-w-0">
              {l.name} {l.note && <span className="text-xs text-muted-foreground">{l.note}</span>}
            </span>
            <Money value={l.amount} className={cn(quiet && "text-muted-foreground")} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the next month asks for, line by line: the user's bills and installments, and the debtors' apart. */
export function MonthDialog({ data, onClose }: { data: MonthDetail; onClose: () => void }) {
  const name = MONTH_NAMES[data.month - 1];
  const href = `/installments?month=${data.month}&year=${data.year}`;
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={name}
      description={`${shortDayLabel(data.startsOn)} to ${shortDayLabel(data.endsOn)}. Bills and installments only: groceries and daily spending come on top.`}
      size="xl"
      footer={
        <FormFooter
          hint={
            <TextLink href={href} className="max-sm:hidden">
              {name} in Installments
            </TextLink>
          }
        >
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button nativeButton={false} className="sm:hidden" render={<Link href={href} />}>
            Installments
          </Button>
        </FormFooter>
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border border-border/60 bg-muted/40 px-4 py-3">
        <span className="text-sm font-semibold">Yours in {name}</span>
        <Money value={data.totals.yours} className="text-xl font-semibold" />
      </div>
      <div className="grid items-start gap-x-10 gap-y-6 md:grid-cols-2">
        <Lines title="Bills" total={data.totals.bills} lines={data.bills} />
        <div className="flex min-w-0 flex-col gap-6 empty:hidden">
          <Lines title="Your installments" total={data.totals.installments} lines={data.installments} />
          <Lines title="For debtors" total={data.totals.debtors} lines={data.debtors} note="Bought for someone else, so not in your total." quiet />
        </div>
      </div>
    </FormDialog>
  );
}
