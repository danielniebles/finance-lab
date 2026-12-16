"use client";

import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { MONTH_NAMES } from "@/lib/format";
import { MonthStatusSlot } from "@/components/shared/month-status-slot";

export function MonthNav({
  month,
  year,
  current,
  basePath = "/installments",
}: {
  month: number;
  year: number;
  /** The running financial month, from the server (the page's default). */
  current: { month: number; year: number };
  basePath?: string;
}) {
  const router = useRouter();
  const isCurrent = month === current.month && year === current.year;

  function navigate(delta: number) {
    let m = month + delta;
    let y = year;
    if (m > 12) { m = 1; y++; }
    if (m < 1)  { m = 12; y--; }
    router.push(`${basePath}?month=${m}&year=${y}`);
  }

  return (
    // Stretches across the controls row on phones (PageHeader). "Today"
    // sits beside the label (MonthStatusSlot) on any other month.
    <div className="flex items-center gap-2 max-lg:flex-1">
      <Button variant="outline" size="icon-lg" aria-label="Previous month" onClick={() => navigate(-1)}>
        <ChevronLeftIcon className="size-5" />
      </Button>
      <div className="flex min-w-0 flex-1 items-center justify-center gap-2 lg:w-48 lg:flex-none">
        <span className="font-heading text-sm font-semibold whitespace-nowrap">
          {MONTH_NAMES[month - 1]} {year}
        </span>
        <MonthStatusSlot
          isCurrent={isCurrent}
          showInProgress={false}
          currentLabel={`${MONTH_NAMES[current.month - 1]} ${current.year}`}
          onToday={() => router.push(basePath)}
        />
      </div>
      <Button variant="outline" size="icon-lg" aria-label="Next month" onClick={() => navigate(1)}>
        <ChevronRightIcon className="size-5" />
      </Button>
    </div>
  );
}
