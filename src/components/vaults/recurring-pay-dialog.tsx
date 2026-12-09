"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormDialog, FormFooter, Money, MoneyInput, OptionSelect } from "@/components/ds";
import { payRecurringExpense } from "@/lib/actions/recurring";
import { amountToDigits } from "@/lib/form-format";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { shortfallsAfterPaying, type Shortfall } from "@/lib/vault-allocation";
import type { RecurringExpenseRow } from "@/lib/queries/recurring";
import type { VaultWithMetrics } from "@/lib/queries/vaults";

/**
 * Record a payment of a recurring expense, optionally taking the money out
 * of its funding vault. Was a hand-built overlay (no focus trap, Escape or
 * phone layout); now the shared FormDialog.
 */
function usePayForm(expense: RecurringExpenseRow | null, onClose: () => void) {
  const [amount, setAmount] = useState("");
  const [fromVaultId, setFromVaultId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Prefill each time a different expense is opened.
  const id = expense ? expense.id : null;
  const [lastId, setLastId] = useState<string | null>(null);
  if (id !== lastId) {
    setLastId(id);
    if (expense) {
      setAmount(amountToDigits(expense.estimatedAmount));
      setFromVaultId(expense.fundingVaultId);
      setError(null);
    }
  }

  const value = parseFloat(amount);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expense || !(value > 0)) return;
    setError(null);
    startTransition(async () => {
      try {
        await payRecurringExpense(expense.id, { amount: value, fromVaultId: fromVaultId ?? undefined });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
      }
    });
  };
  return { amount, value, setAmount, fromVaultId, setFromVaultId, pending, error, canSubmit: value > 0, submit };
}

function payTitle(expense: RecurringExpenseRow | null): string {
  return expense ? `Pay ${expense.name}` : "Pay";
}

/** Expenses sharing the chosen vault that would end short after this payment (ADR-070). */
function payShortfalls(
  expense: RecurringExpenseRow | null,
  items: RecurringExpenseRow[],
  vault: VaultWithMetrics | undefined,
  value: number,
): Shortfall[] {
  if (!expense || !vault || !(value > 0)) return [];
  const siblings = items.filter((i) => i.fundingVaultId === vault.id);
  return shortfallsAfterPaying(vault.balance, siblings, expense.id, value);
}

export function RecurringPayDialog({
  expense,
  items,
  recurringVaults,
  onClose,
}: {
  expense: RecurringExpenseRow | null;
  /** Every active recurring expense, to warn when a payment eats another's share. */
  items: RecurringExpenseRow[];
  recurringVaults: VaultWithMetrics[];
  onClose: () => void;
}) {
  const { amount, value, setAmount, fromVaultId, setFromVaultId, pending, error, canSubmit, submit } = usePayForm(expense, onClose);
  const showVault = Boolean(expense?.fundingVaultId) && recurringVaults.length > 0;
  const shortfalls = payShortfalls(expense, items, recurringVaults.find((v) => v.id === fromVaultId), value);

  return (
    <FormDialog
      open={expense !== null}
      onOpenChange={(o) => !o && onClose()}
      title={payTitle(expense)}
      onSubmit={submit}
      footer={
        <FormFooter hint={error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : undefined}>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || !canSubmit}>
            {pending ? "Saving…" : "Record payment"}
          </Button>
        </FormFooter>
      }
    >
      <Field
        label="Amount"
        htmlFor="pay-amount"
        hint={<>Estimated <Money value={expense?.estimatedAmount ?? 0} className="text-foreground" /></>}
      >
        <MoneyInput id="pay-amount" size="lg" value={amount} onValueChange={setAmount} required disabled={pending} />
      </Field>
      {showVault && (
        <PayFromVault value={fromVaultId} onChange={setFromVaultId} vaults={recurringVaults} disabled={pending} />
      )}
      {expense && <ShortfallWarning expense={expense} shortfalls={shortfalls} />}
    </FormDialog>
  );
}

function PayFromVault({
  value,
  onChange,
  vaults,
  disabled,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  vaults: VaultWithMetrics[];
  disabled: boolean;
}) {
  const vault = vaults.find((v) => v.id === value);
  return (
    <Field
      label="Take it from vault"
      optional
      hint={vault ? <>In the vault: <Money value={vault.balance} className="text-foreground" /></> : "None: the vault isn't touched."}
    >
      <OptionSelect
        ariaLabel="Take it from vault"
        value={value}
        onChange={onChange}
        noneLabel="None"
        options={vaults.map((v) => ({ value: v.id, label: v.name }))}
        disabled={disabled}
      />
    </Field>
  );
}

/** A caution, not a block: the vault balance stays the only hard limit. */
function ShortfallWarning({ expense, shortfalls }: { expense: RecurringExpenseRow; shortfalls: Shortfall[] }) {
  if (shortfalls.length === 0) return null;
  return (
    <div role="status" className={cn("rounded-xl px-4 py-3 text-sm", TONE_CLASSES.caution.soft)}>
      <p>
        {expense.name} has <Money value={expense.covered} /> covered in the vault, so this payment leaves:
      </p>
      <ul className="mt-1.5 flex flex-col gap-0.5">
        {shortfalls.map((s) => (
          <li key={s.id}>
            <span className="font-semibold">{s.name}</span> (
            {new Date(s.dueDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })}){" "}
            <Money value={s.lost} className="font-semibold" /> short
          </li>
        ))}
      </ul>
    </div>
  );
}
