"use client";

import { IncomeSplitIcon } from "@/lib/icons";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckField, DateField, Field, FormDialog, FormFooter, FormReadout, Money, MoneyInput, StatusChip } from "@/components/ds";
import { approveIncome } from "@/lib/actions/income";
import { localISODate } from "@/lib/form-format";
import { dateInputValue, formatStoredDate } from "@/lib/format";
import { ledgerEffect, splitAmounts, type IncomeOccurrence } from "@/lib/income-display";
import type { IncomeScheduleRow } from "@/lib/queries/income";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { seriesClass } from "./split-view";

type LineState = { checked: boolean; override: string | null };

type FormState = { amount: string; receivedOn: string; lines: LineState[]; updateExpected: boolean };

function initialState(o: IncomeOccurrence, s: IncomeScheduleRow): FormState {
  return {
    amount: String(Math.round(o.actual ?? o.expected)),
    receivedOn: o.match ? dateInputValue(o.match.date) : localISODate(new Date()),
    lines: s.rules.map(() => ({ checked: true, override: null })),
    updateExpected: true,
  };
}

function lineAmounts(form: FormState, s: IncomeScheduleRow): number[] {
  const { amounts } = splitAmounts(Number(form.amount || 0), s.rules);
  return form.lines.map((l, i) => (l.override !== null ? Number(l.override || 0) : amounts[i]));
}

function Line({
  index,
  name,
  sub,
  amount,
  state,
  onChange,
}: {
  index: number;
  name: string;
  sub: string;
  amount: number;
  state: LineState;
  onChange: (l: LineState) => void;
}) {
  const id = `income-line-${index}`;
  return (
    <div className={cn("grid min-h-12 grid-cols-[1.25rem_0.625rem_minmax(0,1fr)_8rem] items-center gap-3 border-t border-border/60 py-2 first:border-t-0", !state.checked && "opacity-60")}>
      {/* Wrapped: base-ui's Checkbox renders a hidden <input> sibling that would take a grid cell. */}
      <span className="flex">
        <Checkbox id={id} checked={state.checked} onCheckedChange={(v) => onChange({ ...state, checked: v === true })} />
      </span>
      <span aria-hidden className={cn("size-2.5 rounded-sm", seriesClass(index))} />
      <label htmlFor={id} className="flex min-w-0 cursor-pointer flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{sub}</span>
      </label>
      <MoneyInput
        value={String(amount)}
        onValueChange={(v) => onChange({ ...state, override: v })}
        disabled={!state.checked}
        placeholder="0"
      />
    </div>
  );
}

function DifferenceNote({ landed, expected }: { landed: number; expected: number }) {
  const diff = landed - expected;
  if (Math.abs(diff) < expected * 0.01) return null;
  return (
    <p className={cn("rounded-lg px-3 py-2.5 text-sm leading-relaxed", TONE_CLASSES.info.soft)}>
      <Money value={Math.abs(diff)} /> {diff > 0 ? "more" : "less"} than expected. The split is in percentages, so every line
      follows what actually landed.
    </p>
  );
}

/** What Approve does to the income transaction, said before it happens. */
function LedgerNote({ occurrence, landed, walletName }: { occurrence: IncomeOccurrence; landed: number; walletName: string }) {
  const effect = ledgerEffect(occurrence.match, landed);
  if (effect.kind === "keep" || !(landed > 0)) return null;
  return (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {effect.kind === "create" ? (
        <>
          No income transaction found. Approving logs <Money value={landed} className="text-foreground" /> as Income in {walletName}.
        </>
      ) : (
        <>
          Approving updates the matched transaction from <Money value={effect.from} /> to <Money value={landed} className="text-foreground" />.
        </>
      )}
    </p>
  );
}

function SplitLines({
  schedule,
  form,
  setForm,
  amounts,
  moved,
  free,
}: {
  schedule: IncomeScheduleRow;
  form: FormState;
  setForm: (f: FormState) => void;
  amounts: number[];
  moved: number;
  free: number;
}) {
  const ticked = form.lines.filter((l) => l.checked).length;
  return (
    <>
      <div className="flex flex-col">
        {schedule.rules.map((r, i) => (
          <Line
            key={r.id}
            index={i}
            name={r.targetName}
            sub={`${r.kind === "vault" ? "Vault" : "Transfer"} · ${r.percent}%`}
            amount={amounts[i]}
            state={form.lines[i]}
            onChange={(l) => setForm({ ...form, lines: form.lines.map((x, j) => (j === i ? l : x)) })}
          />
        ))}
        <div className="grid min-h-11 grid-cols-[1.25rem_0.625rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-border py-2">
          <span />
          <span aria-hidden className="size-2.5 rounded-sm bg-meter-track" />
          <span className="text-sm text-muted-foreground">Free · stays in {schedule.walletName}</span>
          <Money value={free} className="text-sm text-muted-foreground" />
        </div>
      </div>
      <FormReadout label={`Moves ${ticked} ${ticked === 1 ? "amount" : "amounts"}`}>
        <Money value={moved} />
      </FormReadout>
    </>
  );
}

function approveInput(occurrence: IncomeOccurrence, schedule: IncomeScheduleRow, form: FormState) {
  const landed = Number(form.amount || 0);
  const amounts = lineAmounts(form, schedule);
  const changed = Math.abs(landed - schedule.amount) >= schedule.amount * 0.01;
  return {
    scheduleId: schedule.id,
    dueOn: dateInputValue(occurrence.dueOn),
    amount: landed,
    receivedOn: form.receivedOn,
    signal: occurrence.match ? { source: occurrence.match.source, id: occurrence.match.id } : null,
    lines: schedule.rules.flatMap((r, i) => (form.lines[i]?.checked ? [{ ruleId: r.id, amount: amounts[i] }] : [])),
    updateExpected: changed && form.updateExpected && schedule.cadenceMonths !== null,
  };
}

/** Approve split carries the Income split glyph; plain Mark received when there are no rules. */
function ApproveButton({ split, disabled }: { split: boolean; disabled: boolean }) {
  return (
    <Button type="submit" disabled={disabled}>
      {split && <IncomeSplitIcon aria-hidden="true" />}
      {split ? "Approve split" : "Mark received"}
    </Button>
  );
}

/** "Split your prima": confirm what landed and approve the moves (ADR-069). Nothing moves before Approve. */
export function ApproveDialog({
  open,
  onOpenChange,
  occurrence,
  schedule,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  occurrence: IncomeOccurrence;
  schedule: IncomeScheduleRow;
}) {
  const [form, setForm] = useState(() => initialState(occurrence, schedule));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setForm(initialState(occurrence, schedule));
      setError(null);
    }
  }

  const landed = Number(form.amount || 0);
  const amounts = lineAmounts(form, schedule);
  const moved = amounts.reduce((s, a, i) => s + (form.lines[i]?.checked ? a : 0), 0);
  const changed = Math.abs(landed - schedule.amount) >= schedule.amount * 0.01;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await approveIncome(approveInput(occurrence, schedule, form));
      if (res.error) setError(res.error);
      else onOpenChange(false);
    });
  }

  const hasRules = schedule.rules.length > 0;
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={hasRules ? `Split ${schedule.name}` : `${schedule.name} landed`}
      description={
        <span className="flex flex-wrap items-center gap-2">
          {occurrence.match && <StatusChip tone="positive">Landed {formatStoredDate(occurrence.match.date, { month: "short", day: "numeric" })}</StatusChip>}
          <span>
            Expected ~<Money value={schedule.amount} /> on {formatStoredDate(occurrence.dueOn, { month: "short", day: "numeric" })} in {schedule.walletName}.
          </span>
        </span>
      }
      onSubmit={submit}
      size="lg"
      footer={
        <FormFooter hint={error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : hasRules ? "Untick a line to leave it free." : undefined}>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Not now
          </Button>
          <ApproveButton split={hasRules} disabled={pending} />
        </FormFooter>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Landed" htmlFor="income-landed">
          <MoneyInput id="income-landed" value={form.amount} onValueChange={(v) => setForm({ ...form, amount: v, lines: form.lines.map((l) => ({ ...l, override: null })) })} />
        </Field>
        <Field label="On" htmlFor="income-on">
          <DateField id="income-on" value={form.receivedOn} onChange={(v) => setForm({ ...form, receivedOn: v })} />
        </Field>
      </div>
      <LedgerNote occurrence={occurrence} landed={landed} walletName={schedule.walletName} />
      <DifferenceNote landed={landed} expected={schedule.amount} />
      {hasRules && <SplitLines schedule={schedule} form={form} setForm={setForm} amounts={amounts} free={landed - moved} moved={moved} />}
      {changed && schedule.cadenceMonths !== null && (
        <CheckField
          id="income-update-expected"
          label={
            <>
              Expect <Money value={landed} /> next time too
            </>
          }
          hint="Untick if this was a one-off. You can edit it any time."
          checked={form.updateExpected}
          onChange={(v) => setForm({ ...form, updateExpected: v })}
        />
      )}
    </FormDialog>
  );
}
