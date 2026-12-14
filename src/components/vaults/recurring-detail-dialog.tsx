"use client";

import { useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { FormDialog, FormFooter, Money, ReadingGrid, StatusChip } from "@/components/ds";
import { moveRecurringPriority, skipRecurringCycle } from "@/lib/actions/recurring";
import { TONE_CLASSES, toneForRecurringStatus } from "@/lib/status";
import { cadenceLabel, coveragePlace } from "@/lib/vault-display";
import { rollCycle } from "@/lib/recurring-utils";
import { CoverageCell, statusLabel } from "./recurring-coverage";
import type { RecurringExpenseRow } from "@/lib/queries/recurring";

function dueLabel(d: Date): string {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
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
  const [confirmingSkip, setConfirmingSkip] = useState(false);

  // Reset per opened expense.
  const [lastId, setLastId] = useState<string | null>(null);
  const id = expense?.id ?? null;
  if (id !== lastId) {
    setLastId(id);
    setError(null);
    setConfirmingSkip(false);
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
  const errorHint = error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : undefined;

  const footer = (
    <DetailFooter
      expense={expense}
      confirmingSkip={confirmingSkip}
      setConfirmingSkip={setConfirmingSkip}
      pending={pending}
      errorHint={errorHint}
      onSkip={() => run(() => skipRecurringCycle(expense.id), onClose)}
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
          { label: "Next due", value: dueLabel(expense.nextDueDate) },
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
        </div>
      )}
    </FormDialog>
  );
}


function DetailFooter({
  expense,
  confirmingSkip,
  setConfirmingSkip,
  pending,
  errorHint,
  onSkip,
  onPay,
  onEdit,
}: {
  expense: RecurringExpenseRow;
  confirmingSkip: boolean;
  setConfirmingSkip: (v: boolean) => void;
  pending: boolean;
  errorHint: React.ReactNode;
  onSkip: () => void;
  onPay: () => void;
  onEdit: () => void;
}) {
  if (confirmingSkip) {
    const next = rollCycle(new Date(expense.nextDueDate), expense.cadenceMonths);
    return (
      <FormFooter hint={errorHint ?? `Moves it to ${dueLabel(next)} without a payment. Its envelope keeps what it holds.`}>
        <Button type="button" variant="outline" onClick={() => setConfirmingSkip(false)} disabled={pending}>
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
      <Button type="button" variant="outline" onClick={() => setConfirmingSkip(true)} disabled={pending}>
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
