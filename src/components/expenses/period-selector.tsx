"use client";

import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { MONTH_NAMES } from "@/lib/format";
import { MonthStatusSlot } from "@/components/shared/month-status-slot";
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

/**
 * "25 de nov – 24 de dic"; compact drops the "de" ("25 nov – 24 dic") so it
 * fits one line on phones, beside the wallet menu.
 */
function periodRangeLabel(month: number, year: number, startDay: number, compact = false): string {
  const start = new Date(year, month - 2, startDay);
  const end = new Date(year, month - 1, startDay - 1);
  const fmt = (d: Date) =>
    compact
      ? `${d.getDate()} ${d.toLocaleDateString("es-CO", { month: "short" }).replace(".", "")}`
      : d.toLocaleDateString("es-CO", { month: "short", day: "numeric" });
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

  return (
    // Fills the controls row on phones; a fixed width beside the header
    // action from lg up. "In progress" and "Today" share one slot
    // (MonthStatusSlot), so the label never shifts.
    <div className="flex min-w-0 items-center gap-2 max-lg:flex-1 lg:w-80">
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
          <span className="font-heading text-sm font-semibold whitespace-nowrap">
            <span className="sm:hidden">{MONTH_NAMES[selectedMonth - 1].slice(0, 3)}</span>
            <span className="max-sm:hidden">{MONTH_NAMES[selectedMonth - 1]}</span> {selectedYear}
          </span>
          <MonthStatusSlot
            isCurrent={isCurrentMonth}
            currentLabel={`${MONTH_NAMES[current.month - 1]} ${current.year}`}
            onToday={() =>
              router.push(
                buildExpensesUrl(currentParams, { month: String(current.month), year: String(current.year) }),
              )
            }
          />
        </div>
        {startDay > 1 && (
          <div className="mt-0.5 text-xs whitespace-nowrap text-muted-foreground">
            <span className="sm:hidden">{periodRangeLabel(selectedMonth, selectedYear, startDay, true)}</span>
            <span className="max-sm:hidden">{periodRangeLabel(selectedMonth, selectedYear, startDay)}</span>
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

    </div>
  );
}
