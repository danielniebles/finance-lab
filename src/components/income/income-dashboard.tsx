"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { HeaderAction, Money, PageHeader, SectionHeader, StatusChip } from "@/components/ds";
import { skipIncome, stopIncome } from "@/lib/actions/income";
import { localISODate } from "@/lib/form-format";
import { dateInputValue, formatStoredDate } from "@/lib/format";
import { cadenceLabel, comingInRows, freePercent, needsAction, occurrenceLabel, rulesTotal, splitAmounts, type IncomeOccurrence } from "@/lib/income-display";
import type { IncomePlan, IncomeScheduleRow } from "@/lib/queries/income";
import { TONE_CLASSES, toneForIncome } from "@/lib/status";
import { cn } from "@/lib/utils";
import { ApproveDialog } from "./approve-dialog";
import { ScheduleDialog } from "./schedule-dialog";
import { SplitBar, SplitLegs } from "./split-view";

type DialogState = { kind: "schedule"; schedule?: IncomeScheduleRow } | { kind: "approve"; occurrence: IncomeOccurrence } | null;

const CARD = "rounded-2xl border border-border/60 bg-card p-5 sm:p-6";

function day(d: Date): string {
  return formatStoredDate(d, { month: "short", day: "numeric" });
}

function occKey(o: IncomeOccurrence): string {
  return `${o.scheduleId}:${dateInputValue(o.dueOn)}`;
}

function LandedCard({ o, s, onReview }: { o: IncomeOccurrence; s: IncomeScheduleRow; onReview: () => void }) {
  const landed = o.actual ?? o.expected;
  const { amounts } = splitAmounts(landed, s.rules);
  const moved = amounts.reduce((a, b) => a + b, 0);
  return (
    <section className={cn(CARD, "flex flex-col gap-3")} aria-label={`${s.name} landed`}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip tone="positive">Landed {o.match ? day(o.match.date) : ""}</StatusChip>
        <span className="text-xs text-muted-foreground">Nothing moves until you approve</span>
      </div>
      <h2 className="font-heading text-lg font-semibold">Split {s.name}</h2>
      <p className="text-sm text-muted-foreground">
        <Money value={landed} className="text-foreground" /> in {s.walletName}, matched to {s.name} (~
        <Money value={s.amount} />
        ). The split moves <Money value={moved} className="text-foreground" />.
      </p>
      <SplitBar percents={s.rules.map((r) => r.percent)} />
      <div className="flex flex-wrap gap-2 max-sm:[&>*]:h-11 max-sm:[&>*]:flex-1">
        <Button onClick={onReview}>Review split</Button>
      </div>
    </section>
  );
}

function LateCard({ o, s, onReceived }: { o: IncomeOccurrence; s: IncomeScheduleRow; onReceived: () => void }) {
  const [pending, startTransition] = useTransition();
  const due = dateInputValue(o.dueOn);
  const options = [
    { title: "It landed", sub: "Confirm the amount, then split it", action: "Mark received", run: onReceived },
    {
      title: "Not this time",
      sub: s.cadenceMonths ? "Skip it. The next one stays planned." : "Skip it.",
      action: "Skip",
      run: () => startTransition(async () => void (await skipIncome(s.id, due))),
    },
    {
      title: "I don't get it anymore",
      sub: "Stop expecting it. Past ones stay in history.",
      action: "Stop",
      danger: true,
      run: () => startTransition(async () => void (await stopIncome(s.id, due, localISODate(new Date())))),
    },
  ];
  return (
    <section className={cn(CARD, "flex flex-col gap-3")} aria-label={`${s.name} is late`}>
      <StatusChip tone="caution" className="self-start">
        {occurrenceLabel(o)}
      </StatusChip>
      <h2 className="font-heading text-lg font-semibold">{s.name} hasn&apos;t landed</h2>
      <p className="text-sm text-muted-foreground">
        Expected ~<Money value={o.expected} /> on {day(o.dueOn)} in {s.walletName} · {cadenceLabel(s.cadenceMonths).toLowerCase()}.
      </p>
      <ul className="flex flex-col">
        {options.map((opt) => (
          <li key={opt.action} className="border-t border-border/60 first:border-t-0">
            <button
              type="button"
              disabled={pending}
              onClick={opt.run}
              className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-left disabled:opacity-60"
            >
              <span className="flex flex-col">
                <span className="text-sm font-semibold">{opt.title}</span>
                <span className="text-xs text-muted-foreground">{opt.sub}</span>
              </span>
              <span className={cn("text-sm font-semibold", opt.danger ? TONE_CLASSES.danger.text : "text-primary")}>{opt.action}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NextHero({ o, s, onEdit }: { o: IncomeOccurrence; s: IncomeScheduleRow; onEdit: () => void }) {
  const total = rulesTotal(s.rules);
  return (
    <section className={cn(CARD, "surface-glow flex flex-col gap-5")} aria-label={`Next: ${s.name}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="font-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground">Next · {s.name}</span>
          <span className="flex items-baseline gap-1 font-mono text-3xl font-semibold tabular-nums">
            ~<Money value={o.expected} />
          </span>
          <span className="text-sm text-muted-foreground">
            ~{day(o.dueOn)} · lands in {s.walletName} · {cadenceLabel(s.cadenceMonths).toLowerCase()}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <StatusChip tone={toneForIncome(o.status)}>{occurrenceLabel(o)}</StatusChip>
          <Button variant="outline" onClick={onEdit}>
            Edit
          </Button>
        </div>
      </div>
      {s.rules.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground">Planned split</span>
            <span className="text-xs text-muted-foreground">{total}% moves · {freePercent(s.rules)}% stays free</span>
          </div>
          <SplitBar percents={s.rules.map((r) => r.percent)} />
          <SplitLegs rules={s.rules} amount={o.expected} walletName={s.walletName} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No split yet: it all stays in {s.walletName}. Edit it to send part to vaults or a wallet.</p>
      )}
    </section>
  );
}

function OccurrenceRow({ o, s, onOpen }: { o: IncomeOccurrence; s: IncomeScheduleRow; onOpen: () => void }) {
  const split = s.rules.length > 0 ? ` · split ${rulesTotal(s.rules)}%` : "";
  return (
    <li className="border-t border-border/60 first:border-t-0">
      <button type="button" onClick={onOpen} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-left">
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{s.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {day(o.dueOn)} · {s.walletName}
            {split}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <Money value={o.actual ?? o.expected} className={cn("text-sm", o.status === "skipped" && "text-muted-foreground line-through")} />
          <StatusChip tone={toneForIncome(o.status)}>{occurrenceLabel(o)}</StatusChip>
        </span>
      </button>
    </li>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <section className={cn(CARD, "flex flex-col items-start gap-3")}>
      <h2 className="font-heading text-lg font-semibold">No income declared yet</h2>
      <p className="max-w-prose text-sm text-muted-foreground">
        Declare your Nóminas, primas and bonuses: Safe to spend counts them before payday, and when a prima lands you get its
        split ready to approve.
      </p>
      <Button onClick={onAdd}>Expect income</Button>
    </section>
  );
}

function pickHero(occurrences: IncomeOccurrence[]): IncomeOccurrence | undefined {
  const upcoming = occurrences.filter((o) => o.status === "expected");
  return upcoming.find((o) => o.kind !== "SALARY") ?? upcoming[0];
}

/** /income (ADR-069): what needs you, the next income and its split, and what's coming in. */
export function IncomeDashboard({ plan }: { plan: IncomePlan }) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const byId = new Map(plan.schedules.map((s) => [s.id, s]));
  const rows = plan.occurrences.filter((o) => byId.has(o.scheduleId));
  const actions = rows.filter((o) => needsAction(o, (byId.get(o.scheduleId)?.rules.length ?? 0) > 0));
  const hero = pickHero(rows);
  const listed = comingInRows(rows, (id) => byId.get(id)?.cadenceMonths ?? null);
  const close = (open: boolean) => !open && setDialog(null);
  const open = (o: IncomeOccurrence) =>
    setDialog(o.status === "landed" || o.status === "late" ? { kind: "approve", occurrence: o } : { kind: "schedule", schedule: byId.get(o.scheduleId) });

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeader
        title="Income"
        description="What you expect to get paid, and where it goes when it lands."
        action={<HeaderAction label="Expect income" shortLabel="Add" onClick={() => setDialog({ kind: "schedule" })} />}
      />
      {plan.schedules.length === 0 && <EmptyState onAdd={() => setDialog({ kind: "schedule" })} />}
      {actions.map((o) => {
        const s = byId.get(o.scheduleId) as IncomeScheduleRow;
        const review = () => setDialog({ kind: "approve", occurrence: o });
        return o.status === "late" ? <LateCard key={occKey(o)} o={o} s={s} onReceived={review} /> : <LandedCard key={occKey(o)} o={o} s={s} onReview={review} />;
      })}
      {hero && <NextHero o={hero} s={byId.get(hero.scheduleId) as IncomeScheduleRow} onEdit={() => setDialog({ kind: "schedule", schedule: byId.get(hero.scheduleId) })} />}
      {listed.length > 0 && (
        <section className={CARD}>
          <SectionHeader title="Coming in" />
          <ul className="mt-2 flex flex-col">
            {listed.map((o) => (
              <OccurrenceRow key={occKey(o)} o={o} s={byId.get(o.scheduleId) as IncomeScheduleRow} onOpen={() => open(o)} />
            ))}
          </ul>
        </section>
      )}
      <ScheduleDialog open={dialog?.kind === "schedule"} onOpenChange={close} schedule={dialog?.kind === "schedule" ? dialog.schedule : undefined} plan={plan} />
      {dialog?.kind === "approve" && (
        <ApproveDialog open onOpenChange={close} occurrence={dialog.occurrence} schedule={byId.get(dialog.occurrence.scheduleId) as IncomeScheduleRow} />
      )}
    </div>
  );
}
