"use client";

import { IncomeSplitIcon } from "@/lib/icons";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckField, DateField, Field, FormDialog, FormFooter, FormReadout, Money, MoneyInput, StatusChip } from "@/components/ds";
import { approveIncome, type ApproveIncomeInput } from "@/lib/actions/income";
import { localISODate } from "@/lib/form-format";
import { dateInputValue, formatStoredDate } from "@/lib/format";
import { ledgerEffect, splitAmounts, type IncomeOccurrence } from "@/lib/income-display";
import { isExtra, type LandingPlan } from "@/lib/landing-plan";
import type { LoadedCostPlan } from "@/lib/queries/cost-plan";
import type { IncomeScheduleRow } from "@/lib/queries/income";
import { shortDayLabel } from "@/lib/safe-to-spend-display";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { landingFor, LandingSummary, restTarget } from "./landing-view";
import { ruleSub, seriesClass } from "./split-view";

/** What the user changed on a line; without an entry it's ticked at its suggested amount. */
type LineEdit = { checked: boolean; override: string | null };

type FormState = { amount: string; receivedOn: string; edits: Record<string, LineEdit>; updateExpected: boolean };

/** One amount to move: a line of the split, a cost that comes back, or the rest to savings. */
type MoveLine = { key: string; kind: "rule" | "cost" | "savings"; id: string; name: string; sub: string; suggested: number };

const UNTOUCHED: LineEdit = { checked: true, override: null };

function initialState(o: IncomeOccurrence): FormState {
  return {
    amount: String(Math.round(o.actual ?? o.expected)),
    receivedOn: o.match ? dateInputValue(o.match.date) : localISODate(new Date()),
    edits: {},
    updateExpected: true,
  };
}

function amountOf(line: MoveLine, edits: FormState["edits"]): number {
  const e = edits[line.key] ?? UNTOUCHED;
  if (!e.checked) return 0;
  return e.override === null ? line.suggested : Number(e.override || 0);
}

function ruleLines(s: IncomeScheduleRow, amounts: number[]): MoveLine[] {
  return s.rules.map((r, i) => ({ key: r.id, kind: "rule", id: r.id, name: r.targetName, sub: ruleSub(r), suggested: amounts[i] }));
}

/** Every amount the income moves: a salary's split, or an extra's payments, costs by date and savings. */
function moveLines(s: IncomeScheduleRow, landed: number, landing: LandingPlan | null, plan: LoadedCostPlan): MoveLine[] {
  if (!landing) return ruleLines(s, splitAmounts(landed, s.rules).amounts);
  const rest = restTarget(s, plan);
  return [
    ...ruleLines(s, landing.rules),
    ...landing.costs.map((c): MoveLine => ({ key: c.id, kind: "cost", id: c.id, name: c.name, sub: `Due ${shortDayLabel(c.dueOn)}`, suggested: c.amount })),
    ...(rest ? [{ key: "savings", kind: "savings" as const, id: rest.walletId, name: "Savings", sub: `Transfer to ${rest.name}`, suggested: Math.max(0, landing.rest) }] : []),
  ];
}

function Line({ index, line, edit, onChange }: { index: number; line: MoveLine; edit: LineEdit; onChange: (l: LineEdit) => void }) {
  const id = `income-line-${index}`;
  return (
    <div className={cn("grid min-h-12 grid-cols-[1.25rem_0.625rem_minmax(0,1fr)_8rem] items-center gap-3 border-t border-border/60 py-2 first:border-t-0", !edit.checked && "opacity-60")}>
      {/* Wrapped: base-ui's Checkbox renders a hidden <input> sibling that would take a grid cell. */}
      <span className="flex">
        <Checkbox id={id} checked={edit.checked} onCheckedChange={(v) => onChange({ ...edit, checked: v === true })} />
      </span>
      <span aria-hidden className={cn("size-2.5 rounded-sm", seriesClass(index))} />
      <label htmlFor={id} className="flex min-w-0 cursor-pointer flex-col">
        <span className="truncate text-sm font-medium">{line.name}</span>
        <span className="text-xs text-muted-foreground">{line.sub}</span>
      </label>
      <MoneyInput value={edit.override ?? String(line.suggested)} onValueChange={(v) => onChange({ ...edit, override: v })} disabled={!edit.checked} placeholder="0" aria-label={`Amount for ${line.name}`} />
    </div>
  );
}

function DifferenceNote({ landed, expected, extra, payments }: { landed: number; expected: number; extra: boolean; payments: boolean }) {
  const diff = landed - expected;
  if (Math.abs(diff) < expected * 0.01) return null;
  const follow = payments ? "Vaults and wallets follow what actually landed; payments keep their amount." : "The split is in percentages, so every line follows what actually landed.";
  return (
    <p className={cn("rounded-lg px-3 py-2.5 text-sm leading-relaxed", TONE_CLASSES.info.soft)}>
      <Money value={Math.abs(diff)} /> {diff > 0 ? "more" : "less"} than expected. {extra ? "The plan follows what actually landed." : follow}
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

function EditableLines({ lines, form, setForm, landed, walletName }: { lines: MoveLine[]; form: FormState; setForm: (f: FormState) => void; landed: number; walletName: string }) {
  const amounts = lines.map((l) => amountOf(l, form.edits));
  const moved = amounts.reduce((s, a) => s + a, 0);
  const count = amounts.filter((a) => a > 0).length;
  return (
    <>
      <div className="flex flex-col">
        {lines.map((l, i) => (
          <Line key={l.key} index={i} line={l} edit={form.edits[l.key] ?? UNTOUCHED} onChange={(e) => setForm({ ...form, edits: { ...form.edits, [l.key]: e } })} />
        ))}
        <div className="grid min-h-11 grid-cols-[1.25rem_0.625rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-border py-2">
          <span />
          <span aria-hidden className="size-2.5 rounded-sm bg-meter-track" />
          <span className="text-sm text-muted-foreground">Free · stays in {walletName}</span>
          <Money value={landed - moved} className="text-sm text-muted-foreground" />
        </div>
      </div>
      <FormReadout label={`Moves ${count} ${count === 1 ? "amount" : "amounts"}`}>
        <Money value={moved} />
      </FormReadout>
    </>
  );
}

function approveInput(occurrence: IncomeOccurrence, schedule: IncomeScheduleRow, form: FormState, lines: MoveLine[]): ApproveIncomeInput {
  const landed = Number(form.amount || 0);
  const moves = lines.map((l) => ({ ...l, amount: amountOf(l, form.edits) })).filter((l) => l.amount > 0);
  const saved = moves.find((l) => l.kind === "savings");
  return {
    scheduleId: schedule.id,
    dueOn: dateInputValue(occurrence.dueOn),
    amount: landed,
    receivedOn: form.receivedOn,
    signal: occurrence.match ? { source: occurrence.match.source, id: occurrence.match.id } : null,
    lines: moves.filter((l) => l.kind === "rule").map((l) => ({ ruleId: l.id, amount: l.amount })),
    costs: moves.filter((l) => l.kind === "cost").map((l) => ({ id: l.id, amount: l.amount })),
    savings: saved ? { walletId: saved.id, amount: saved.amount } : null,
    updateExpected: differs(landed, schedule.amount) && form.updateExpected && schedule.cadenceMonths !== null,
  };
}

function differs(landed: number, expected: number): boolean {
  return Math.abs(landed - expected) >= expected * 0.01;
}

/** Approve split carries the Income split glyph; plain Mark received when nothing moves. */
function ApproveButton({ extra, moves, disabled }: { extra: boolean; moves: boolean; disabled: boolean }) {
  const label = extra ? "Approve" : "Approve split";
  return (
    <Button type="submit" disabled={disabled}>
      {moves && <IncomeSplitIcon aria-hidden="true" />}
      {moves ? label : "Mark received"}
    </Button>
  );
}

function Description({ occurrence, schedule }: { occurrence: IncomeOccurrence; schedule: IncomeScheduleRow }) {
  const day = (d: Date) => formatStoredDate(d, { month: "short", day: "numeric" });
  return (
    <span className="flex flex-wrap items-center gap-2">
      {occurrence.match && <StatusChip tone="positive">Landed {day(occurrence.match.date)}</StatusChip>}
      <span>
        Expected ~<Money value={schedule.amount} /> on {day(occurrence.dueOn)} in {schedule.walletName}.
      </span>
    </span>
  );
}

type BodyProps = {
  landing: LandingPlan | null;
  lines: MoveLine[];
  schedule: IncomeScheduleRow;
  plan: LoadedCostPlan;
  form: FormState;
  setForm: (f: FormState) => void;
  editing: boolean;
  onEdit: () => void;
};

/** A split's lines to edit; for an extra, first its plan by date to read, with the lines behind Change. */
function MovesBody({ landing, lines, schedule, plan, form, setForm, editing, onEdit }: BodyProps) {
  if (lines.length === 0) return null;
  if (!landing || editing) return <EditableLines lines={lines} form={form} setForm={setForm} landed={Number(form.amount || 0)} walletName={schedule.walletName} />;
  return (
    <div className="flex flex-col gap-3">
      <LandingSummary landing={landing} schedule={schedule} plan={plan} />
      <p className="text-sm leading-relaxed text-muted-foreground">First what&apos;s due before the next prima, soonest first, then savings.</p>
      <Button type="button" variant="outline" className="self-start max-sm:h-11 max-sm:self-stretch" onClick={onEdit}>
        Change
      </Button>
    </div>
  );
}

function NextTimeField({ schedule, form, setForm }: Pick<BodyProps, "schedule" | "form" | "setForm">) {
  const landed = Number(form.amount || 0);
  if (!differs(landed, schedule.amount) || schedule.cadenceMonths === null) return null;
  return (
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
  );
}

/** What landed and where it goes (ADR-069, ADR-093). Nothing moves before Approve. */
export function ApproveDialog({
  open,
  onOpenChange,
  occurrence,
  schedule,
  costPlan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  occurrence: IncomeOccurrence;
  schedule: IncomeScheduleRow;
  costPlan: LoadedCostPlan;
}) {
  const [form, setForm] = useState(() => initialState(occurrence));
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const landed = Number(form.amount || 0);
  const extra = isExtra(schedule.kind);
  // It landed: what's due sooner counts too, even if the income came early.
  const landing = extra ? landingFor({ ...occurrence, status: "landed" }, schedule.rules, landed, costPlan) : null;
  const lines = moveLines(schedule, landed, landing, costPlan);
  const moves = lines.some((l) => l.suggested > 0);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await approveIncome(approveInput(occurrence, schedule, form, lines));
      if (res.error) setError(res.error);
      else onOpenChange(false);
    });
  }

  const hint = moves && (!extra || editing) ? "Untick a line to leave it free." : undefined;
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={moves && !extra ? `Split ${schedule.name}` : `${schedule.name} landed`}
      description={<Description occurrence={occurrence} schedule={schedule} />}
      onSubmit={submit}
      size="lg"
      footer={
        <FormFooter hint={error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : hint}>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Not now
          </Button>
          <ApproveButton extra={extra} moves={moves} disabled={pending} />
        </FormFooter>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Landed" htmlFor="income-landed">
          <MoneyInput id="income-landed" value={form.amount} onValueChange={(amount) => setForm({ ...form, amount, edits: {} })} />
        </Field>
        <Field label="On" htmlFor="income-on">
          <DateField id="income-on" value={form.receivedOn} onChange={(v) => setForm({ ...form, receivedOn: v })} />
        </Field>
      </div>
      <LedgerNote occurrence={occurrence} landed={landed} walletName={schedule.walletName} />
      <DifferenceNote landed={landed} expected={schedule.amount} extra={extra} payments={schedule.rules.some((r) => r.kind === "payment")} />
      <MovesBody landing={landing} lines={lines} schedule={schedule} plan={costPlan} form={form} setForm={setForm} editing={editing} onEdit={() => setEditing(true)} />
      <NextTimeField schedule={schedule} form={form} setForm={setForm} />
    </FormDialog>
  );
}
