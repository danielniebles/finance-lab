import Link from "next/link";
import { Money, StatusChip } from "@/components/ds";
import { formatStoredDate } from "@/lib/format";
import { occurrenceLabel, rulesTotal, splitAmounts, type IncomeOccurrence } from "@/lib/income-display";
import type { IncomeScheduleRow } from "@/lib/queries/income";
import { toneForIncome } from "@/lib/status";

function subline(o: IncomeOccurrence, s: IncomeScheduleRow): React.ReactNode {
  const day = formatStoredDate(o.dueOn, { month: "short", day: "numeric" });
  if (o.status === "landed") return "Landed · your split is ready to approve";
  if (o.status === "late") return `Expected ~${day} · did it land somewhere else?`;
  if (s.rules.length === 0) return `~${day} · ${s.walletName}`;
  const { free } = splitAmounts(o.expected, s.rules);
  return (
    <>
      ~{day} · split {rulesTotal(s.rules)}% · <Money value={free} /> free
    </>
  );
}

/**
 * Slim Home band under Safe to spend (ADR-069): the next prima or bonus, or
 * an income that needs you (landed with a split, or late). Opens /income.
 */
export function IncomeReminder({ occurrence, schedule }: { occurrence: IncomeOccurrence; schedule: IncomeScheduleRow }) {
  return (
    <Link
      href="/income"
      className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-info/30 bg-info/5 px-4 py-3 transition-colors hover:bg-info/10 sm:px-5"
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-semibold">
          {schedule.name} · <span className="whitespace-nowrap">~<Money value={occurrence.actual ?? occurrence.expected} /></span>
        </span>
        <span className="text-xs leading-relaxed text-muted-foreground">{subline(occurrence, schedule)}</span>
      </span>
      <StatusChip tone={toneForIncome(occurrence.status)}>{occurrenceLabel(occurrence)}</StatusChip>
    </Link>
  );
}
