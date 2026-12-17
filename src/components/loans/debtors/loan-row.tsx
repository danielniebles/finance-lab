"use client";

import { Fragment, useState } from "react";
import { ColorDot, Masked, Meter, Money, StatusChip } from "@/components/ds";
import { formatStoredDate } from "@/lib/format";
import { computeLoanMeta, loanChip } from "@/lib/loan-display";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import type { AccountWithBalance, DebtorWithLoans, LoanWithRemaining } from "@/lib/queries/loans";
import { LoanForm } from "../loan-form";
import { MASK } from "../lib/constants";

export const LOAN_GRID = "xl:grid xl:grid-cols-[7rem_minmax(0,1fr)_8rem_9.5rem_3rem_5.5rem] xl:items-center xl:gap-x-4";

/** "27 feb 2026" — es-CO's own short format ("27 de feb de 26") wraps in the column. */
export function loanDate(value: Date): string {
  const d = new Date(value);
  const month = formatStoredDate(d, { month: "short" }).replace(".", "");
  return `${d.getUTCDate()} ${month} ${d.getUTCFullYear()}`;
}

function Amount({ value, masked, className }: { value: number; masked: boolean; className?: string }) {
  return (
    <Masked masked={masked} className={cn("font-mono", className)}>
      <Money value={value} className={className} />
    </Masked>
  );
}

/** Remaining amount, plus a repaid meter only once something has been repaid. */
function Remaining({ loan, pct, masked }: { loan: LoanWithRemaining; pct: number; masked: boolean }) {
  return (
    <span className="flex flex-col items-end gap-1">
      {loan.remaining > 0 ? (
        <Amount value={loan.remaining} masked={masked} className="text-sm font-semibold" />
      ) : (
        <span className="text-sm text-muted-foreground">—</span>
      )}
      {loan.isActive && loan.paid > 0 && (
        // Stays in privacy mode, grey and without numbers, so the row keeps its height.
        <span className="flex w-full max-w-36 items-center gap-1.5">
          <Meter value={pct} size="sm" label="Repaid" masked={masked} className="flex-1" />
          <Masked masked={masked} className="font-mono text-xs text-muted-foreground">{`${pct.toFixed(0)}%`}</Masked>
        </span>
      )}
    </span>
  );
}

// One responsive row: on phones the note + remaining sit on top and the
// date · original · age meta under them; from sm up it's the column grid
// whose header lives in LoanList.
export function LoanRow({
  loan,
  accounts,
  debtors,
  masked,
}: {
  loan: LoanWithRemaining;
  accounts: AccountWithBalance[];
  debtors: DebtorWithLoans[];
  masked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const meta = computeLoanMeta(loan);
  const chip = loanChip(loan, meta);
  const ageClass = meta.isStale ? cn("font-medium", TONE_CLASSES.caution.text) : "text-muted-foreground";
  const account = masked ? MASK : loan.accountName;

  return (
    <Fragment>
      <li
        onClick={masked ? undefined : () => setOpen(true)}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-border/40 px-4 py-3 first:border-t-0",
          LOAN_GRID,
          !loan.isActive && "opacity-70",
          !masked && "cursor-pointer transition-colors hover:bg-muted/30",
        )}
      >
        <span className="hidden items-center gap-2 whitespace-nowrap text-xs text-muted-foreground xl:flex">
          <ColorDot color={loan.accountColor} title={account} />
          {loanDate(loan.date)}
        </span>
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <ColorDot color={loan.accountColor} className="xl:hidden" />
          <Masked masked={masked} className={cn("truncate", !loan.notes && "text-muted-foreground")}>
            {loan.notes ?? loan.accountName}
          </Masked>
        </span>
        <Amount value={loan.amount} masked={masked} className="hidden text-right text-xs text-muted-foreground xl:block" />
        <span className="row-span-2 xl:row-span-1">
          <Remaining loan={loan} pct={meta.pct} masked={masked} />
        </span>
        <span className={cn("hidden text-right text-xs xl:block", ageClass)}>{meta.ageLabel}</span>
        <span className="hidden justify-end xl:flex">{chip && <StatusChip tone={chip.tone}>{chip.label}</StatusChip>}</span>

        {/* Phone meta line */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground xl:hidden">
          {loanDate(loan.date)} · of <Amount value={loan.amount} masked={masked} /> ·{" "}
          <span className={ageClass}>{meta.ageLabel}</span>
          {chip && <StatusChip tone={chip.tone}>{chip.label}</StatusChip>}
        </span>
      </li>
      {/* Sibling, not child: the dialog's clicks must not bubble to the row. */}
      {!masked && (
        <LoanForm open={open} onClose={() => setOpen(false)} accounts={accounts} debtors={debtors} editing={loan} />
      )}
    </Fragment>
  );
}
