"use client";

import { useState } from "react";
import { ChevronRightIcon, AddIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { Money, SectionHeader, StatusChip } from "@/components/ds";
import { TONE_CLASSES, toneForRecurringStatus } from "@/lib/status";
import { cadenceLabel } from "@/lib/vault-display";
import { cn } from "@/lib/utils";
import { RecurringExpenseForm, type RecurringFormContext } from "./recurring-expense-form";
import { RecurringPayDialog } from "./recurring-pay-dialog";
import { RecurringDetailDialog } from "./recurring-detail-dialog";
import { CoverageCell, statusLabel } from "./recurring-coverage";
import type { RecurringExpenseRow } from "@/lib/queries/recurring";
import type { VaultWithMetrics } from "@/lib/queries/vaults";

// ─── Types ────────────────────────────────────────────────────────────────────

type Props = {
  recurringData: {
    items: RecurringExpenseRow[];
    totalSetAsideThisMonth: number;
    dueThisMonth: RecurringExpenseRow[];
    next90Days: RecurringExpenseRow[];
  };
  recurringVaults: VaultWithMetrics[];
  formContext: RecurringFormContext;
};

// date · expense · status · total · covered · set aside · chevron. Below lg (phones, tablets): two
// columns, the rest wraps under the name.
const ROW_GRID =
  "grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 px-4 py-3 lg:grid-cols-[3.5rem_minmax(0,1.4fr)_minmax(7rem,auto)_minmax(7rem,0.8fr)_minmax(9rem,1.2fr)_minmax(7rem,0.8fr)_1rem] sm:px-5";
const HEAD = "font-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground";

// ─── Row ──────────────────────────────────────────────────────────────────────

/** Calendar-style date tile; tinted when the expense needs attention. */
function DateTile({ item }: { item: RecurringExpenseRow }) {
  const date = new Date(item.nextDueDate);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  const tone = item.status === "DueSoon" || item.status === "Overdue" ? toneForRecurringStatus(item.status) : "neutral";
  return (
    <span
      className={cn(
        "flex w-14 shrink-0 flex-col items-center rounded-lg py-1.5 leading-tight",
        TONE_CLASSES[tone].soft,
        tone === "neutral" && "text-foreground",
      )}
      aria-label={date.toLocaleDateString("es-CO", { year: "numeric", month: "long", day: "numeric" })}
    >
      <span className="font-mono text-base font-semibold tabular-nums">{date.getDate()}</span>
      <span className="text-[11px] font-semibold uppercase">
        {date.toLocaleDateString("en-US", { month: "short" })}
        {!thisYear && ` ${String(date.getFullYear()).slice(2)}`}
      </span>
    </span>
  );
}

// The whole row opens the expense (pay / skip / edit live in its dialog).
function RecurringRow({ item, onOpen }: { item: RecurringExpenseRow; onOpen: () => void }) {
  const meta = [cadenceLabel(item.cadenceMonths), item.fundingVaultName ?? "no funding vault", item.categoryName].filter(Boolean);
  return (
    <li className="border-t border-border/60 first:border-t-0">
      <button
        type="button"
        onClick={onOpen}
        className={cn(ROW_GRID, "w-full text-left text-sm transition-colors hover:bg-muted/30")}
      >
        <DateTile item={item} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate font-semibold">{item.name}</span>
            <Money value={item.estimatedAmount} className="shrink-0 lg:hidden" />
          </span>
          <span className="truncate text-xs text-muted-foreground">{meta.join(" · ")}</span>
        </span>
        <span className="max-lg:col-start-2">
          <StatusChip tone={toneForRecurringStatus(item.status)}>{statusLabel(item)}</StatusChip>
        </span>
        <Money value={item.estimatedAmount} className="text-right max-lg:hidden" />
        <span className="max-lg:col-start-2">
          <CoverageCell item={item} />
        </span>
        <span className="text-right max-lg:col-start-2 max-lg:text-left">
          <Money value={item.setAsideThisMonth} />
          <span className="text-xs text-muted-foreground">/mo</span>
        </span>
        <ChevronRightIcon className="size-4 text-muted-foreground max-lg:hidden" aria-hidden="true" />
      </button>
    </li>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export function RecurringList({ recurringData, recurringVaults, formContext }: Props) {
  const { items } = recurringData;

  const [formOpen, setFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<RecurringExpenseRow | undefined>(undefined);
  const [openId, setOpenId] = useState<string | null>(null);
  const [paying, setPaying] = useState<RecurringExpenseRow | null>(null);

  // Read from the latest data, so the dialog follows reorders and skips.
  const opened = items.find((i) => i.id === openId) ?? null;

  function openCreate() {
    setEditingExpense(undefined);
    setFormOpen(true);
  }

  function openEdit(expense: RecurringExpenseRow) {
    setOpenId(null);
    setEditingExpense(expense);
    setFormOpen(true);
  }

  function openPay(expense: RecurringExpenseRow) {
    setOpenId(null);
    setPaying(expense);
  }

  return (
    <section aria-label="Recurring expenses">
      <SectionHeader
        title="Recurring expenses · next due"
        trailing={
          <Button variant="outline" size="sm" onClick={openCreate}>
            <AddIcon className="size-4" aria-hidden="true" />
            Add recurring
          </Button>
        }
        className="mb-3"
      />

      {items.length === 0 ? (
        <div className="rounded-md border border-dashed p-10 text-center text-muted-foreground">
          <p className="text-sm">No recurring expenses yet — add your first to start tracking upcoming bills.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card">
          <div className={cn(ROW_GRID, "bg-muted/40 py-2.5 max-lg:hidden")} aria-hidden="true">
            <span />
            <span className={HEAD}>Expense</span>
            <span className={HEAD}>Status</span>
            <span className={cn(HEAD, "text-right")}>Total</span>
            <span className={HEAD}>Covered in vault</span>
            <span className={cn(HEAD, "text-right")}>Set aside</span>
            <span />
          </div>
          <ul>
            {[...items]
              .sort((x, y) => new Date(x.nextDueDate).getTime() - new Date(y.nextDueDate).getTime())
              .map((item) => (
                <RecurringRow key={item.id} item={item} onOpen={() => setOpenId(item.id)} />
              ))}
          </ul>
        </div>
      )}

      <RecurringDetailDialog
        expense={opened}
        items={items}
        onClose={() => setOpenId(null)}
        onPay={openPay}
        onEdit={openEdit}
      />

      {/* key forces remount on every open so the useState initializer sees the
          current expense (base-nova doesn't call onOpenChange on external open) */}
      <RecurringExpenseForm
        key={`${formOpen ? "open" : "closed"}-${editingExpense?.id ?? "create"}`}
        open={formOpen}
        onClose={() => setFormOpen(false)}
        expense={editingExpense}
        recurringVaults={recurringVaults}
        context={formContext}
      />

      <RecurringPayDialog
        expense={paying}
        items={items}
        recurringVaults={recurringVaults}
        onClose={() => setPaying(null)}
      />
    </section>
  );
}
