"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ColorDot, FormDialog, FormFooter, Money, StatusChip } from "@/components/ds";
import { reopenIncome, skipIncome } from "@/lib/actions/income";
import { dateInputValue, formatCOP, formatStoredDate } from "@/lib/format";
import { cadenceLabel, canMarkReceived, occurrenceLabel, reopenLabel, SPLIT_KIND_LABELS, type IncomeMove, type IncomeOccurrence } from "@/lib/income-display";
import { isExtra } from "@/lib/landing-plan";
import type { LoadedCostPlan } from "@/lib/queries/cost-plan";
import type { IncomeHistoryRow, IncomeScheduleRow } from "@/lib/queries/income";
import { TONE_CLASSES, toneForIncome } from "@/lib/status";
import { cn } from "@/lib/utils";
import { IncomeBreakdown } from "./landing-view";

function day(d: Date): string {
  return formatStoredDate(d, { weekday: "short", month: "short", day: "numeric" });
}

/** An expected occurrence (ADR-074): this one first — mark it received or skip it — then the schedule. */
export function ExpectedDialog({
  o,
  s,
  costPlan,
  onClose,
  onReceived,
  onEdit,
}: {
  o: IncomeOccurrence | null;
  s: IncomeScheduleRow | undefined;
  costPlan: LoadedCostPlan;
  onClose: () => void;
  onReceived: () => void;
  onEdit: () => void;
}) {
  const [pending, startTransition] = useTransition();
  if (!o || !s) return null;
  const skip = () =>
    startTransition(async () => {
      await skipIncome(s.id, dateInputValue(o.dueOn));
      onClose();
    });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={s.name}
      footer={
        <FormFooter hint="Edit income changes it from the next one on. Splits already made stay as they were.">
          <Button type="button" variant="outline" disabled={pending} onClick={skip}>
            Skip this one
          </Button>
          <Button type="button" variant="outline" onClick={onEdit}>
            Edit income
          </Button>
          {canMarkReceived(o) && (
            <Button type="button" onClick={onReceived}>
              Mark received
            </Button>
          )}
        </FormFooter>
      }
    >
      <div className="flex flex-col gap-2">
        <StatusChip tone={toneForIncome(o.status)} className="self-start">
          {occurrenceLabel(o)}
        </StatusChip>
        <p className="text-sm text-muted-foreground">
          Expected ~<Money value={o.expected} className="text-foreground" /> on {day(o.dueOn)} in {s.walletName} ·{" "}
          {cadenceLabel(s.cadenceMonths).toLowerCase()}.
        </p>
      </div>
      {isExtra(s.kind) || s.rules.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="font-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground">When it lands</span>
          <IncomeBreakdown occurrence={o} schedule={s} amount={o.expected} plan={costPlan} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No split: it all stays in {s.walletName}.</p>
      )}
    </FormDialog>
  );
}

function MoveList({ moves, free, walletName }: { moves: IncomeMove[]; free: number; walletName: string }) {
  return (
    <ul className="flex flex-col">
      {moves.map((m) => (
        <li key={`${m.kind}:${m.targetId}`} className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 py-2 first:border-t-0">
          <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium">
              <ColorDot color={m.color} className="size-2" />
              {m.name}
            </span>
            <span className="text-xs text-muted-foreground">
              {SPLIT_KIND_LABELS[m.kind]}
              {m.parts > 1 ? ` · ${m.parts} expenses` : ""}
            </span>
          </span>
          <Money value={m.amount} className="text-sm" />
        </li>
      ))}
      <li className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border py-2">
        <span className="text-sm text-muted-foreground">Free · stayed in {walletName}</span>
        <Money value={free} className="text-sm text-muted-foreground" />
      </li>
    </ul>
  );
}

function undoText(row: IncomeHistoryRow, moved: number): string {
  if (row.status === "skipped") return "It goes back to expected, and counts in Safe to spend again if it lands in a spending wallet.";
  if (row.moves.length === 0) return "It goes back to pending: Landed while its income transaction matches, so you can approve it again.";
  const names = row.moves.map((m) => m.name).join(", ");
  if (row.moves.some((m) => m.kind === "payment")) {
    return `Takes back ${formatCOP(moved)} (${names}): the moves and the payments' expenses are deleted. It goes back to Landed so you can split it again.`;
  }
  return `Takes ${formatCOP(moved)} back out of ${names} and deletes those moves. It goes back to Landed so you can split it again.`;
}

function historyChip(row: IncomeHistoryRow): string {
  if (row.status === "skipped") return "Skipped";
  return row.receivedOn ? `Received ${formatStoredDate(row.receivedOn, { month: "short", day: "numeric" })}` : "Received";
}

function HistoryBody({ row, s }: { row: IncomeHistoryRow; s: IncomeScheduleRow }) {
  const landed = row.amount ?? 0;
  const moved = row.moves.reduce((sum, m) => sum + m.amount, 0);
  const received = row.status === "received";
  return (
    <>
      <div className="flex flex-col gap-2">
        <StatusChip tone={toneForIncome(row.status)} className="self-start">
          {historyChip(row)}
        </StatusChip>
        <p className="text-sm text-muted-foreground">
          {received ? (
            <>
              <Money value={landed} className="text-foreground" /> in {s.walletName}. Was due {day(row.dueOn)}.
            </>
          ) : (
            <>Was due {day(row.dueOn)} in {s.walletName}. Nothing moved.</>
          )}
        </p>
      </div>
      {received && row.moves.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="font-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground">What moved</span>
          <MoveList moves={row.moves} free={Math.max(0, landed - moved)} walletName={s.walletName} />
        </div>
      )}
      {received && row.moves.length === 0 && <p className="text-sm text-muted-foreground">No split: it all stayed in {s.walletName}.</p>}
    </>
  );
}

function ConfirmBody({ row }: { row: IncomeHistoryRow }) {
  const moved = row.moves.reduce((sum, m) => sum + m.amount, 0);
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="text-foreground">{undoText(row, moved)}</p>
      {row.status === "received" && (
        <p className="text-xs text-muted-foreground">
          The <Money value={row.amount ?? 0} /> income transaction stays: that money did land.
        </p>
      )}
    </div>
  );
}

/** A received or skipped occurrence (ADR-074): what landed, what moved, and undo. */
export function HistoryDialog({ row, s, onClose }: { row: IncomeHistoryRow; s: IncomeScheduleRow | undefined; onClose: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!s) return null;
  const label = reopenLabel(row.status, row.moves.length);
  const undo = () =>
    startTransition(async () => {
      const res = await reopenIncome(row.receiptId);
      if (res.error) setError(res.error);
      else onClose();
    });
  const footer = confirming ? (
    <FormFooter hint={error ?? ""}>
      <Button type="button" variant="outline" autoFocus onClick={() => setConfirming(false)}>
        Keep it
      </Button>
      <Button type="button" variant="destructive" disabled={pending} onClick={undo}>
        {label}
      </Button>
    </FormFooter>
  ) : (
    <FormFooter>
      <Button type="button" variant="outline" className={cn("sm:mr-auto", TONE_CLASSES.danger.text)} onClick={() => setConfirming(true)}>
        {label}
      </Button>
      <Button type="button" variant="outline" onClick={onClose}>
        Close
      </Button>
    </FormFooter>
  );
  return (
    <FormDialog open onOpenChange={(open) => !open && onClose()} title={confirming ? `${label}?` : s.name} footer={footer}>
      {confirming ? <ConfirmBody row={row} /> : <HistoryBody row={row} s={s} />}
    </FormDialog>
  );
}
