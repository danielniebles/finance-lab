"use client";

import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { MONTH_NAMES } from "@/lib/format";
import { StatusChip } from "@/components/ds";
import { buildExpensesUrl, type ExpensesSearchParams } from "@/lib/build-expenses-url";

function currentFinancialMonth(startDay: number): { month: number; year: number } {
  const today = new Date();
  const day = today.getDate();
  let month = today.getMonth() + 1;
  let year = today.getFullYear();
  if (day >= startDay) {
    month++;
    if (month > 12) { month = 1; year++; }
  }
  return { month, year };
}

function periodRangeLabel(month: number, year: number, startDay: number): string {
  const start = new Date(year, month - 2, startDay);
  const end = new Date(year, month - 1, startDay - 1);
  const fmt = (d: Date) =>
    d.toLocaleDateString("es-CO", { month: "short", day: "numeric" });
  return `${fmt(start)} – ${fmt(end)}`;
}

type MonthEntry = { month: number; year: number; status?: string };

/**
 * Prev/next within the available months. When the selected month has no data
 * (not in the list), the nearest available months on either side, so
 * navigation is never locked.
 */
function neighbourMonths(
  availableMonths: MonthEntry[],
  selectedMonth: number,
  selectedYear: number,
): { prev: MonthEntry | null; next: MonthEntry | null } {
  const idx = availableMonths.findIndex((m) => m.month === selectedMonth && m.year === selectedYear);
  if (idx >= 0) {
    return { prev: availableMonths[idx - 1] ?? null, next: availableMonths[idx + 1] ?? null };
  }
  const sel = selectedYear * 12 + selectedMonth;
  const before = availableMonths.filter((m) => m.year * 12 + m.month < sel);
  const after = availableMonths.filter((m) => m.year * 12 + m.month > sel);
  return { prev: before.at(-1) ?? null, next: after[0] ?? null };
}

export function PeriodSelector({
  selectedMonth,
  selectedYear,
  startDay = 1,
  availableMonths,
  currentParams,
}: {
  selectedMonth: number;
  selectedYear: number;
  startDay?: number;
  availableMonths?: MonthEntry[];
  currentParams: ExpensesSearchParams;
}) {
  const router = useRouter();
  const current = currentFinancialMonth(startDay);
  const isCurrentMonth =
    selectedMonth === current.month && selectedYear === current.year;

  const { prev: prevEntry, next: nextEntry } = availableMonths
    ? neighbourMonths(availableMonths, selectedMonth, selectedYear)
    : { prev: null, next: null };

  // Preserve every other param (view, walletId, groupBy, category, type,
  // search) — changing month must never reset the current view/filters.
  function navigate(entry: MonthEntry) {
    router.push(
      buildExpensesUrl(currentParams, { month: String(entry.month), year: String(entry.year) }),
    );
  }

  function navigateDelta(delta: number) {
    let m = selectedMonth + delta;
    let y = selectedYear;
    if (m > 12) { m = 1; y++; }
    if (m < 1)  { m = 12; y--; }
    router.push(buildExpensesUrl(currentParams, { month: String(m), year: String(y) }));
  }

  const hasPrev = availableMonths ? !!prevEntry : true;
  const hasNext = availableMonths ? !!nextEntry : true;

  // The running financial month is always in progress now that transactions
  // are logged directly (MoneyLover import batch status is legacy, ADR-049).
  const isInProgress = isCurrentMonth;

  return (
    // Fills the controls row on phones; a fixed width beside the header
    // action from lg up.
    <div className="flex items-center gap-2 max-lg:flex-1 lg:w-80">
      <Button
        variant="outline"
        size="icon-lg"
        className="shrink-0"
        aria-label="Previous month"
        disabled={!hasPrev}
        onClick={() => prevEntry ? navigate(prevEntry) : navigateDelta(-1)}
      >
        <ChevronLeftIcon className="size-5" />
      </Button>

      <div className="min-w-0 flex-1 text-center">
        <div className="flex items-center justify-center gap-2">
          <span className="font-heading text-sm font-semibold">
            {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
          </span>
          {isInProgress && (
            <StatusChip tone="info">In progress</StatusChip>
          )}
        </div>
        {startDay > 1 && (
          <div className="mt-0.5 text-xs text-muted-foreground">
            {periodRangeLabel(selectedMonth, selectedYear, startDay)}
          </div>
        )}
      </div>

      <Button
        variant="outline"
        size="icon-lg"
        className="shrink-0"
        aria-label="Next month"
        disabled={!hasNext}
        onClick={() => nextEntry ? navigate(nextEntry) : navigateDelta(1)}
      >
        <ChevronRightIcon className="size-5" />
      </Button>

      {!isCurrentMonth && (
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
          onClick={() =>
            router.push(
              buildExpensesUrl(currentParams, { month: String(current.month), year: String(current.year) }),
            )
          }
        >
          Today
        </Button>
      )}
    </div>
  );
}
