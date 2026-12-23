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
  movedPercent,
  percentToCover,
  rulesError,
  splitAmounts,
  splitHorizon,
  todayValue,
  vaultNeed,
  type IncomeKindValue,
} from "@/lib/income-display";
import type { IncomePlan, IncomeRuleRow, IncomeScheduleRow } from "@/lib/queries/income";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { seriesClass } from "./split-view";

type PaymentState = { name: string; amount: string; categoryId: string | null };

/** A vault or wallet share, or a payment (then target and percent are unused). */
type RuleState = { key: number; target: string | null; percent: string; payment: PaymentState | null };

type SchedulePlan = Pick<IncomePlan, "targets" | "wallets" | "categories">;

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

function ruleState(r: IncomeRuleRow): RuleState {
  if (r.kind === "payment") {
    const payment = { name: r.targetName, amount: String(Math.round(r.amount ?? 0)), categoryId: r.categoryId };
    return { key: ++ruleKey, target: null, percent: "", payment };
  }
  return { key: ++ruleKey, target: r.vaultId ? `vault:${r.vaultId}` : `wallet:${r.walletId}`, percent: String(r.percent), payment: null };
}

function initialState(s: IncomeScheduleRow | undefined): FormState {
  if (!s) return { name: "", kind: "PRIMA", amount: "", firstDate: localISODate(new Date()), cadence: "6", walletId: null, rules: [] };
  return {
    name: s.name,
    kind: s.kind,
    amount: String(Math.round(s.amount)),
    firstDate: dateInputValue(s.firstDate),
    cadence: String(s.cadenceMonths ?? 0),
    walletId: s.walletId,
    rules: s.rules.map(ruleState),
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
    rules: f.rules.map((r) => ({
      target: r.target,
      percent: Number(r.percent || 0),
      payment: r.payment && { ...r.payment, amount: Number(r.payment.amount || 0) },
    })),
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

/** A payment made from the income when it lands (ADR-092): name, category, fixed amount. */
function PaymentRow({
  payment,
  index,
  categories,
  onChange,
  onRemove,
}: {
  payment: PaymentState;
  index: number;
  categories: IncomePlan["categories"];
  onChange: (p: PaymentState) => void;
  onRemove: () => void;
}) {
  return (
    <div className="grid grid-cols-[0.625rem_minmax(0,1fr)_2.75rem] items-start gap-2 border-t border-border/60 py-2 first:border-t-0">
      <span aria-hidden className={cn("mt-3.75 size-2.5 rounded-sm", seriesClass(index))} />
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <Input
          aria-label={`Payment name for line ${index + 1}`}
          value={payment.name}
          onChange={(e) => onChange({ ...payment, name: e.target.value })}
          placeholder="What you pay"
          className="h-10 sm:col-span-2"
        />
        <OptionSelect
          value={payment.categoryId}
          onChange={(categoryId) => onChange({ ...payment, categoryId })}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
          placeholder="Category"
          ariaLabel={`Payment category for line ${index + 1}`}
        />
        <MoneyInput
          aria-label={`Payment amount for line ${index + 1}`}
          value={payment.amount}
          onValueChange={(amount) => onChange({ ...payment, amount })}
          placeholder="0"
        />
      </div>
      <Button type="button" variant="ghost" size="icon" className="-my-0.5 size-11" aria-label={`Remove line ${index + 1}`} onClick={onRemove}>
        <CloseIcon aria-hidden />
      </Button>
    </div>
  );
}

function AddLine({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="min-h-11 gap-1 text-xs text-muted-foreground" onClick={onClick}>
      <AddIcon className="size-3.5" aria-hidden />
      {label}
    </Button>
  );
}

function SplitFields({
  form,
  setForm,
  plan,
}: {
  form: FormState;
  setForm: (f: FormState) => void;
  plan: SchedulePlan;
}) {
  const amount = Number(form.amount || 0);
  const rules = form.rules.map((r) => ({ percent: Number(r.percent || 0), amount: r.payment && Number(r.payment.amount || 0) }));
  const moved = movedPercent(amount, rules);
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
  const add = (r: Omit<RuleState, "key">) => setForm({ ...form, rules: [...form.rules, { key: ++ruleKey, ...r }] });
  const remove = (i: number) => setForm({ ...form, rules: form.rules.filter((_, j) => j !== i) });
  const update = (i: number, r: RuleState) => setForm({ ...form, rules: form.rules.map((x, j) => (j === i ? r : x)) });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <FieldGroupLabel>Split when it lands</FieldGroupLabel>
        <span className={cn("font-mono text-xs tabular-nums", moved > 100 ? TONE_CLASSES.danger.text : "text-muted-foreground")}>
          {moved}% of 100
        </span>
      </div>
      <div className="flex flex-col">
        {form.rules.map((r, i) =>
          r.payment ? (
            <PaymentRow
              key={r.key}
              payment={r.payment}
              index={i}
              categories={plan.categories}
              onChange={(payment) => update(i, { ...r, payment })}
              onRemove={() => remove(i)}
            />
          ) : (
            <RuleRow
              key={r.key}
              rule={r}
              index={i}
              amount={amount}
              othersPercent={moved - Number(r.percent || 0)}
              options={options}
              onChange={(next) => update(i, next)}
              onRemove={() => remove(i)}
            />
          ),
        )}
      </div>
      <div className="flex flex-wrap gap-x-2">
        <AddLine label="Add vault or wallet" onClick={() => add({ target: null, percent: "", payment: null })} />
        <AddLine label="Add payment" onClick={() => add({ target: null, percent: "", payment: { name: "", amount: "", categoryId: null } })} />
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {form.kind === "SALARY"
          ? "Costs that come back don't need a percentage: what's left each month covers them by date."
          : "Costs due before the next prima are covered first, by date, and the rest goes to savings. Add only payments, goals or other wallets."}
      </p>
      <FormReadout label={form.kind === "SALARY" ? `Free · stays in ${landing}` : "For known costs and savings"}>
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
  plan: SchedulePlan;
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

  const ruleProblem = form.rules.length > 0 ? rulesError(toInput(form).rules, Number(form.amount || 0)) : null;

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
