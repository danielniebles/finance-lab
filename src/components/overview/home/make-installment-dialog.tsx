"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ColorDot, Field, FormDialog, FormFooter, FormReadout, Money, MoneyInput, OptionSelect, SegmentedControl } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dismissInstallmentSuggestion, makeInstallmentFromPayments } from "@/lib/actions/installments";
import type { InstallmentSuggestions, InstallmentSuggestionWithCard } from "@/lib/queries/safe-to-spend";
import { shortDayLabel } from "@/lib/safe-to-spend-display";
import { TONE_CLASSES } from "@/lib/status";

function paymentsLine(s: InstallmentSuggestionWithCard): string {
  const n = s.payments.length;
  return `From ${n} card ${n === 1 ? "payment" : "payments"} · ${s.payments.map((p) => shortDayLabel(p.date)).join(", ")}`;
}

/** Total and left as typed → paid so far; the logged payments are the latest paid ones. */
function slotCounts(total: string, left: string, logged: number) {
  const totalNum = total === "" ? null : Number(total);
  const leftNum = left === "" ? null : Number(left);
  const paid = totalNum !== null && leftNum !== null ? totalNum - leftNum : null;
  const tooFew = paid !== null && paid < logged;
  return { totalNum, leftNum, paid, tooFew, ready: paid !== null && !tooFew };
}

type DialogProps = {
  suggestion: InstallmentSuggestionWithCard;
  context: InstallmentSuggestions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
  /** Picker between suggestions, shown when there's more than one. */
  switcher?: React.ReactNode;
};

/** One suggestion's dialog; remounted per suggestion (key) so its state starts fresh. */
function SuggestionDialog({ suggestion, context, open, onOpenChange, onDone, switcher }: DialogProps) {
  const [description, setDescription] = useState(suggestion.name);
  const [monthly, setMonthly] = useState(String(Math.round(suggestion.amount)));
  const [total, setTotal] = useState("");
  const [left, setLeft] = useState("");
  const [cardId, setCardId] = useState<string | null>(suggestion.cardId);
  const [debtorId, setDebtorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const logged = suggestion.payments.length;
  const { totalNum, leftNum, paid, tooFew, ready } = slotCounts(total, left, logged);
  const monthlyNum = Number(monthly) || 0;
  const perMonth = context.installmentsPerMonth + (debtorId ? 0 : monthlyNum);

  function run(action: () => Promise<void>, message: string) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        toast.success(message);
        onDone();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong");
      }
    });
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready || totalNum === null || leftNum === null) return;
    run(
      () =>
        makeInstallmentFromPayments({
          description,
          monthlyAmount: monthlyNum,
          totalPayments: totalNum,
          paymentsLeft: leftNum,
          transactionIds: suggestion.payments.map((p) => p.id),
          cardId,
          debtorId,
        }),
      `${description} is now an installment`,
    );
  }

  const problem = error ?? (tooFew ? `${logged} already logged, so at least ${logged} paid.` : null);
  const hint = problem ? <span className={TONE_CLASSES.danger.text}>{problem}</span> : undefined;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Make ${suggestion.name} an installment`}
      description={paymentsLine(suggestion)}
      onSubmit={submit}
      footer={
        <FormFooter hint={hint}>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => dismissInstallmentSuggestion(suggestion.key), `${suggestion.name} stays a card payment`)}
          >
            Not an installment
          </Button>
          <Button type="submit" disabled={pending || !ready || monthlyNum <= 0}>
            Make installment
          </Button>
        </FormFooter>
      }
    >
      {switcher}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Description" htmlFor="mi-description">
          <Input id="mi-description" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="Monthly amount" htmlFor="mi-monthly">
          <MoneyInput id="mi-monthly" value={monthly} onValueChange={setMonthly} />
        </Field>
        <Field label="Total payments" htmlFor="mi-total">
          <Input id="mi-total" type="number" inputMode="numeric" min={1} step={1} value={total} onChange={(e) => setTotal(e.target.value)} />
        </Field>
        <Field label="Payments left" htmlFor="mi-left" aside={ready ? `${paid} paid` : undefined}>
          <Input id="mi-left" type="number" inputMode="numeric" min={0} step={1} value={left} onChange={(e) => setLeft(e.target.value)} />
        </Field>
        <Field label="Card" htmlFor="mi-card" optional>
          <OptionSelect
            id="mi-card"
            value={cardId}
            onChange={setCardId}
            noneLabel="No card"
            options={context.cards.map((c) => ({ value: c.id, label: c.name, leading: <ColorDot color={c.color} /> }))}
          />
        </Field>
        <Field
          label="For a debtor"
          htmlFor="mi-debtor"
          optional
          hint="If they pay it back or it's paid from savings, it stays out of Safe to spend."
        >
          <OptionSelect
            id="mi-debtor"
            value={debtorId}
            onChange={setDebtorId}
            noneLabel="No, it's mine"
            options={context.debtors.map((d) => ({ value: d.id, label: d.name }))}
          />
        </Field>
      </div>
      <FormReadout label="Your installments each month (debtors apart)">
        <Money value={perMonth} />
      </FormReadout>
    </FormDialog>
  );
}

/** "Apple Watch", "Apple Watch and Cuota mueble", "Apple Watch, Nu and 2 more". */
function suggestionNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/**
 * Card payments that look like installments (ADR-068): a link on the Safe to
 * spend card opens a dialog; with several, a picker at its top switches
 * between them.
 */
export function InstallmentSuggestionLink({ context }: { context: InstallmentSuggestions }) {
  const [open, setOpen] = useState(false);
  const [handled, setHandled] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const pending = context.items.filter((s) => !handled.has(s.key));
  const current = pending.find((s) => s.key === selected) ?? pending[0];
  const n = pending.length;
  if (!current) return null;

  const switcher =
    n > 1 ? (
      <SegmentedControl
        ariaLabel="Card payment to review"
        size="sm"
        value={current.key}
        onChange={setSelected}
        options={pending.map((s) => ({ value: s.key, label: s.name }))}
        className="self-start"
      />
    ) : undefined;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-1.5 text-left text-sm text-muted-foreground hover:text-foreground"
      >
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-chart-5" />
        <span>
          {suggestionNames(pending.map((s) => s.name))} {n === 1 ? "looks like an installment" : "look like installments"}{" "}
          · <span className="font-semibold text-primary">Review</span>
        </span>
      </button>
      <SuggestionDialog
        key={current.key}
        suggestion={current}
        context={context}
        open={open}
        onOpenChange={setOpen}
        switcher={switcher}
        onDone={() => {
          setHandled((h) => new Set(h).add(current.key));
          setSelected(null);
          if (n <= 1) setOpen(false);
        }}
      />
    </>
  );
}
