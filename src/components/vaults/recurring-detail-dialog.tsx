"use client";

import { useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FormDialog, FormFooter, Money, ReadingGrid, StatusChip } from "@/components/ds";
import { moveRecurringPriority, skipRecurringCycle, undoRecurringPayment } from "@/lib/actions/recurring";
import { TONE_CLASSES, toneForRecurringStatus } from "@/lib/status";
import { cadenceLabel, coveragePlace, lastPaymentCopy } from "@/lib/vault-display";
import { rollCycle } from "@/lib/recurring-utils";
import { CoverageCell, statusLabel } from "./recurring-coverage";
import type { LastRecurringPayment, RecurringExpenseRow } from "@/lib/queries/recurring";

type Confirming = "skip" | "undo" | null;

function shortDate(d: Date): string {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Due dates are stored at UTC midnight: read the UTC day, or Bogotá shows the day before. */
function dueLabel(d: Date): string {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * One recurring expense, opened from its row: the facts, its share of the
 * vault and place in the vault's order, and the actions (pay, skip, edit).
 */
export function RecurringDetailDialog({
  expense,
  items,
  onClose,
  onPay,
  onEdit,
}: {
  expense: RecurringExpenseRow | null;
  items: RecurringExpenseRow[];
  onClose: () => void;
  onPay: (expense: RecurringExpenseRow) => void;
  onEdit: (expense: RecurringExpenseRow) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);

  // Reset per opened expense.
  const [lastId, setLastId] = useState<string | null>(null);
  const id = expense?.id ?? null;
  if (id !== lastId) {
    setLastId(id);
    setError(null);
    setConfirming(null);
  }

  function run(action: () => Promise<unknown>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        after?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
      }
    });
  }

  if (!expense) return null;
  const place = coveragePlace(items, expense);
  const lastLine = (boxed: boolean) => (
    <LastPaymentLine expense={expense} boxed={boxed} confirming={confirming} pending={pending} onUndo={() => setConfirming("undo")} />
  );
  const errorHint = error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : undefined;

  const footer = (
    <DetailFooter
      expense={expense}
      confirming={confirming}
      setConfirming={setConfirming}
      pending={pending}
      errorHint={errorHint}
      onSkip={() => run(() => skipRecurringCycle(expense.id), onClose)}
      onUndo={(paymentId) => run(() => undoRecurringPayment(expense.id, paymentId), () => setConfirming(null))}
      onPay={() => onPay(expense)}
      onEdit={() => onEdit(expense)}
    />
  );

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={expense.name}
      description={[cadenceLabel(expense.cadenceMonths), expense.categoryName].filter(Boolean).join(" · ")}
      footer={footer}
    >
      <div>
        <StatusChip tone={toneForRecurringStatus(expense.status)}>{statusLabel(expense)}</StatusChip>
      </div>
      <ReadingGrid
        items={[
          { label: "Total", value: <Money value={expense.estimatedAmount} /> },
          { label: "Next due", value: dueLabel(nextDueShown(expense, confirming)) },
          {
            label: "Set aside",
            value: (
              <>
                <Money value={expense.setAsideThisMonth} />
                <span className="text-xs text-muted-foreground">/mo</span>
              </>
            ),
          },
        ]}
      />
      {expense.fundingVaultId && (
        <div className="flex flex-col gap-3 rounded-xl border border-border/60 p-4">
          <span className="text-sm">
            Covered in <span className="font-semibold">{expense.fundingVaultName}</span>
          </span>
          <CoverageCell item={expense} />
          {place.of > 1 && (
            <PriorityControls
              expense={expense}
              place={place}
              disabled={pending}
              onMove={(direction) => run(() => moveRecurringPriority(expense.id, direction))}
            />
          )}
          {lastLine(false)}
        </div>
      )}
      {!expense.fundingVaultId && lastLine(true)}
    </FormDialog>
  );
}


function DetailFooter({
  expense,
  confirming,
  setConfirming,
  pending,
  errorHint,
  onSkip,
  onUndo,
  onPay,
  onEdit,
}: {
  expense: RecurringExpenseRow;
  confirming: Confirming;
  setConfirming: (v: Confirming) => void;
  pending: boolean;
  errorHint: React.ReactNode;
  onSkip: () => void;
  onUndo: (paymentId: string) => void;
  onPay: () => void;
  onEdit: () => void;
}) {
  if (confirming === "undo" && expense.lastPayment) {
    return (
      <UndoFooter
        payment={expense.lastPayment}
        vaultName={expense.fundingVaultName}
        pending={pending}
        errorHint={errorHint}
        onCancel={() => setConfirming(null)}
        onUndo={onUndo}
      />
    );
  }
  if (confirming === "skip") {
    const next = rollCycle(new Date(expense.nextDueDate), expense.cadenceMonths);
    return (
      <FormFooter hint={errorHint ?? `Moves it to ${dueLabel(next)} without a payment. Its envelope keeps what it holds.`}>
        <Button type="button" variant="outline" onClick={() => setConfirming(null)} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" disabled={pending} onClick={onSkip}>
          {pending ? "Skipping…" : "Skip this cycle"}
        </Button>
      </FormFooter>
    );
  }
  return (
    <FormFooter hint={errorHint}>
      <Button type="button" variant="ghost" className="sm:mr-auto" onClick={onEdit} disabled={pending}>
        Edit
      </Button>
      <Button type="button" variant="outline" onClick={() => setConfirming("skip")} disabled={pending}>
        Skip cycle
      </Button>
      <Button type="button" onClick={onPay} disabled={pending}>
        Pay
      </Button>
    </FormFooter>
  );
}

/** Place in the vault's coverage order, with move up / down. */
function PriorityControls({
  expense,
  place,
  disabled,
  onMove,
}: {
  expense: RecurringExpenseRow;
  place: { place: number; of: number };
  disabled: boolean;
  onMove: (direction: "up" | "down") => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
      <span className="flex flex-col text-sm">
        <span>
          Priority{" "}
          <span className="font-mono tabular-nums">
            {place.place} of {place.of}
          </span>
        </span>
        <span className="text-xs text-muted-foreground">Gets extra money first, gives it up last</span>
      </span>
      <span className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled || place.place === 1} onClick={() => onMove("up")}>
          <ArrowUpIcon className="size-4" aria-hidden="true" />
          Cover first
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label={`Cover ${expense.name} later`}
          disabled={disabled || place.place === place.of}
          onClick={() => onMove("down")}
        >
          <ArrowDownIcon className="size-4" aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}

/** While confirming Undo, the due date it goes back to. */
function nextDueShown(expense: RecurringExpenseRow, confirming: Confirming): Date {
  return confirming === "undo" && expense.lastPayment ? expense.lastPayment.dueDate : expense.nextDueDate;
}

/**
 * The latest Pay or Skip, with Undo (only that one can be taken back).
 * `boxed` when it stands alone (an expense with no funding vault).
 */
function LastPaymentLine({
  expense,
  boxed,
  confirming,
  pending,
  onUndo,
}: {
  expense: RecurringExpenseRow;
  boxed: boolean;
  confirming: Confirming;
  pending: boolean;
  onUndo: () => void;
}) {
  const payment = expense.lastPayment;
  if (!payment) return null;
  const vaultName = expense.fundingVaultName;
  const dimmed = confirming === "undo";
  const copy = lastPaymentCopy(payment, !!vaultName);
  const fromVault = payment.fromVault && vaultName ? ` · from ${vaultName}` : "";
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 border-t border-border/60 pt-3",
        boxed && "rounded-xl border p-4",
        dimmed && "opacity-55",
      )}
    >
      <span className="flex min-w-0 flex-col text-sm">
        <span>
          {copy.title}{" "}
          {payment.amount > 0 && <Money value={payment.amount} className="font-semibold" />}
          <span className="text-muted-foreground">
            {payment.amount > 0 ? " · " : ""}
            {shortDate(payment.paidAt)}
            {fromVault}
          </span>
        </span>
        <span className="text-xs text-muted-foreground">For the {dueLabel(payment.dueDate)} due date</span>
      </span>
      {!dimmed && (
        <Button type="button" variant="outline" size="sm" disabled={pending || confirming !== null} onClick={onUndo}>
          Undo
        </Button>
      )}
    </div>
  );
}

/** Confirms Undo: where the due date goes back to and what money returns. */
function UndoFooter({
  payment,
  vaultName,
  pending,
  errorHint,
  onCancel,
  onUndo,
}: {
  payment: LastRecurringPayment;
  vaultName: string | null;
  pending: boolean;
  errorHint: React.ReactNode;
  onCancel: () => void;
  onUndo: (paymentId: string) => void;
}) {
  const copy = lastPaymentCopy(payment, !!vaultName);
  const hint = (
    <>
      Back to due {dueLabel(payment.dueDate)}.{" "}
      {copy.refund === "vault" && (
        <>
          <Money value={payment.amount} /> returns to its envelope in {vaultName}.
        </>
      )}
      {copy.refund === "none" && "No money moved."}
      {copy.refund === "outside" && "It wasn't paid from a vault, so no money moves."}
    </>
  );
  return (
    <FormFooter hint={errorHint ?? hint}>
      <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
      <Button type="button" disabled={pending} onClick={() => onUndo(payment.id)}>
        {pending ? "Undoing…" : copy.action}
      </Button>
    </FormFooter>
  );
}
