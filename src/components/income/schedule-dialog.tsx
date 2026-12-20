"use client";

import { useState, useTransition } from "react";
import { AddIcon, CloseIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ColorDot,
  DateField,
  Field,
  FieldGroupLabel,
  FormDialog,
  FormFooter,
  FormReadout,
  Money,
  MoneyInput,
  OptionSelect,
  SegmentedControl,
} from "@/components/ds";
import {
  createIncomeSchedule,
  deleteIncomeSchedule,
  updateIncomeSchedule,
  type IncomeScheduleInput,
} from "@/lib/actions/income";
import { localISODate } from "@/lib/form-format";
import { dateInputValue } from "@/lib/format";
import {
  KIND_LABELS,
  percentToCover,
  rulesError,
  rulesTotal,
  splitAmounts,
  splitHorizon,
  todayValue,
  vaultNeed,
  type IncomeKindValue,
} from "@/lib/income-display";
import type { IncomePlan, IncomeScheduleRow } from "@/lib/queries/income";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { seriesClass } from "./split-view";

type RuleState = { key: number; target: string | null; percent: string };

type FormState = {
  name: string;
  kind: IncomeKindValue;
  amount: string;
  firstDate: string;
  cadence: string;
  walletId: string | null;
  rules: RuleState[];
};

const CADENCES = [
  { value: "0", label: "Once" },
  { value: "1", label: "Every month" },
  { value: "3", label: "Every 3 months" },
  { value: "6", label: "Every 6 months" },
  { value: "12", label: "Every year" },
];

const KINDS = (Object.keys(KIND_LABELS) as IncomeKindValue[]).map((k) => ({ value: k, label: KIND_LABELS[k] }));

let ruleKey = 0;

function initialState(s: IncomeScheduleRow | undefined): FormState {
  if (!s) return { name: "", kind: "PRIMA", amount: "", firstDate: localISODate(new Date()), cadence: "6", walletId: null, rules: [] };
  return {
    name: s.name,
    kind: s.kind,
    amount: String(Math.round(s.amount)),
    firstDate: dateInputValue(s.firstDate),
    cadence: String(s.cadenceMonths ?? 0),
    walletId: s.walletId,
    rules: s.rules.map((r) => ({
      key: ++ruleKey,
      target: r.vaultId ? `vault:${r.vaultId}` : `wallet:${r.walletId}`,
      percent: String(r.percent),
    })),
  };
}

function toInput(f: FormState): IncomeScheduleInput {
  return {
    name: f.name,
    kind: f.kind,
    amount: Number(f.amount || 0),
    firstDate: f.firstDate,
    cadenceMonths: Number(f.cadence) || null,
    walletId: f.walletId ?? "",
    rules: f.rules.map((r) => ({ target: r.target, percent: Number(r.percent || 0) })),
  };
}

/** Digits with at most one dot and 2 decimals, so totals stay readable. */
function cleanPercent(raw: string): string {
  return /^\d*(?:\.\d{0,2})?/.exec(raw.replace(/[^\d.]/g, ""))?.[0] ?? "";
}

type TargetOption = { value: string; label: string; leading?: React.ReactNode; need?: number | null };

/** What the chosen vault still needs, and a one-tap percentage that covers it. */
function NeedNote({ need, percent, fill, onFill }: { need: number; percent: number; fill: number | null; onFill: (p: number) => void }) {
  if (need === 0) return <span className={TONE_CLASSES.positive.text}>Goal met</span>;
  return (
    <>
      <span>
        needs <Money value={need} />
      </span>
      {fill !== null && percent > fill && <span className={TONE_CLASSES.caution.text}>more than it needs</span>}
      {fill !== null && percent !== fill && (
        <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => onFill(fill)}>
          Use {fill}%
        </button>
      )}
    </>
  );
}

function RuleRow({
  rule,
  index,
  amount,
  othersPercent,
  options,
  onChange,
  onRemove,
}: {
  rule: RuleState;
  index: number;
  amount: number;
  othersPercent: number;
  options: TargetOption[];
  onChange: (r: RuleState) => void;
  onRemove: () => void;
}) {
  const share = Math.round((amount * Number(rule.percent || 0)) / 100);
  const need = options.find((o) => o.value === rule.target)?.need;
  return (
    <div className="grid grid-cols-[0.625rem_minmax(0,1fr)_5rem_2.75rem] items-start gap-2 border-t border-border/60 py-2 first:border-t-0">
      <span aria-hidden className={cn("mt-3.75 size-2.5 rounded-sm", seriesClass(index))} />
      <div className="flex min-w-0 flex-col gap-1">
        <OptionSelect
          value={rule.target}
          onChange={(v) => onChange({ ...rule, target: v })}
          options={options}
          placeholder="Vault or wallet"
          ariaLabel={`Split line ${index + 1}`}
        />
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <Money value={share} />
          {need != null && (
            <NeedNote
              need={need}
              percent={Number(rule.percent || 0)}
              fill={percentToCover(need, amount, othersPercent)}
              onFill={(p) => onChange({ ...rule, percent: String(p) })}
            />
          )}
        </div>
      </div>
      <div className="relative">
        <Input
          inputMode="decimal"
          aria-label={`Percent for line ${index + 1}`}
          value={rule.percent}
          onChange={(e) => onChange({ ...rule, percent: cleanPercent(e.target.value) })}
          className="h-10 pr-6 text-right font-mono tabular-nums"
        />
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">
          %
        </span>
      </div>
      <Button type="button" variant="ghost" size="icon" className="-my-0.5 size-11" aria-label={`Remove line ${index + 1}`} onClick={onRemove}>
        <CloseIcon aria-hidden />
      </Button>
    </div>
  );
}

function SplitFields({
  form,
  setForm,
  plan,
}: {
  form: FormState;
  setForm: (f: FormState) => void;
  plan: Pick<IncomePlan, "targets" | "wallets">;
}) {
  const amount = Number(form.amount || 0);
  const rules = form.rules.map((r) => ({ percent: Number(r.percent || 0) }));
  const total = rulesTotal(rules);
  const { free } = splitAmounts(amount, rules);
  const landing = plan.wallets.find((w) => w.id === form.walletId)?.label ?? "the wallet";
  const [today] = useState(() => todayValue(new Date()));
  const until = form.firstDate ? splitHorizon(new Date(`${form.firstDate}T12:00:00Z`), Number(form.cadence) || null, today) : today;
  const options = plan.targets
    .filter((t) => t.value !== `wallet:${form.walletId}`)
    .map((t) => ({
      value: t.value,
      label: t.kind === "vault" ? t.label : `${t.label} · wallet`,
      leading: <ColorDot color={t.color} />,
      need: t.vault ? vaultNeed(t.vault, until) : null,
    }));
  const update = (i: number, r: RuleState) => setForm({ ...form, rules: form.rules.map((x, j) => (j === i ? r : x)) });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <FieldGroupLabel>Split when it lands</FieldGroupLabel>
        <span className={cn("font-mono text-xs tabular-nums", total > 100 ? TONE_CLASSES.danger.text : "text-muted-foreground")}>
          {total}% of 100
        </span>
      </div>
      <div className="flex flex-col">
        {form.rules.map((r, i) => (
          <RuleRow
            key={r.key}
            rule={r}
            index={i}
            amount={amount}
            othersPercent={total - Number(r.percent || 0)}
            options={options}
            onChange={(next) => update(i, next)}
            onRemove={() => setForm({ ...form, rules: form.rules.filter((_, j) => j !== i) })}
          />
        ))}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11 gap-1 self-start text-xs text-muted-foreground"
        onClick={() => setForm({ ...form, rules: [...form.rules, { key: ++ruleKey, target: null, percent: "" }] })}
      >
        <AddIcon className="size-3.5" aria-hidden />
        Add vault or wallet
      </Button>
      <FormReadout label={`Free · stays in ${landing}`}>
        <Money value={free} />
      </FormReadout>
    </div>
  );
}

function MainFields({ form, setForm, plan }: { form: FormState; setForm: (f: FormState) => void; plan: Pick<IncomePlan, "wallets"> }) {
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm({ ...form, [k]: v });
  return (
    <>
      <Field label="Name" htmlFor="income-name">
        <Input id="income-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Prima de diciembre" />
      </Field>
      <Field label="Kind">
        <SegmentedControl ariaLabel="Kind" value={form.kind} onChange={(v) => set("kind", v)} options={KINDS} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount" htmlFor="income-amount" hint="Your best guess. You confirm the real one when it lands.">
          <MoneyInput id="income-amount" value={form.amount} onValueChange={(v) => set("amount", v)} />
        </Field>
        <Field label="Expected on" htmlFor="income-date">
          <DateField id="income-date" value={form.firstDate} onChange={(v) => set("firstDate", v)} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Repeats">
          <OptionSelect value={form.cadence} onChange={(v) => set("cadence", v ?? "0")} options={CADENCES} ariaLabel="Repeats" />
        </Field>
        <Field label="Lands in">
          <OptionSelect
            value={form.walletId}
            onChange={(v) => set("walletId", v)}
            options={plan.wallets.map((w) => ({ value: w.id, label: w.label, leading: <ColorDot color={w.color} /> }))}
            placeholder="Choose a wallet"
            ariaLabel="Lands in"
          />
        </Field>
      </div>
    </>
  );
}

/** Declare or edit expected income and its split (ADR-069). */
export function ScheduleDialog({
  open,
  onOpenChange,
  schedule,
  plan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schedule?: IncomeScheduleRow;
  plan: Pick<IncomePlan, "targets" | "wallets">;
}) {
  const [form, setForm] = useState(() => initialState(schedule));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setForm(initialState(schedule));
      setError(null);
    }
  }

  const ruleProblem = form.rules.length > 0 ? rulesError(toInput(form).rules) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const input = toInput(form);
      const res = schedule ? await updateIncomeSchedule(schedule.id, input) : await createIncomeSchedule(input);
      if (res.error) setError(res.error);
      else onOpenChange(false);
    });
  }

  function remove() {
    if (!schedule) return;
    startTransition(async () => {
      const res = await deleteIncomeSchedule(schedule.id);
      if (res.error) setError(res.error);
      else onOpenChange(false);
    });
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={schedule ? "Edit income" : "Expect income"}
      description="Nothing moves until you approve it when the money lands."
      onSubmit={submit}
      size="lg"
      footer={
        <FormFooter hint={error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : (ruleProblem ?? "Up to 100%. Nothing moves until you approve.")}>
          {schedule && (
            <Button type="button" variant="ghost" className={cn("sm:mr-auto", TONE_CLASSES.danger.text)} onClick={remove} disabled={pending}>
              Delete
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {schedule ? "Save changes" : "Save income"}
          </Button>
        </FormFooter>
      }
    >
      <MainFields form={form} setForm={setForm} plan={plan} />
      <SplitFields form={form} setForm={setForm} plan={plan} />
    </FormDialog>
  );
}
