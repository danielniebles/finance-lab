"use client";

import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { MONTH_NAMES } from "@/lib/format";

export function MonthNav({
  month,
  year,
  basePath = "/installments",
}: {
  month: number;
  year: number;
  basePath?: string;
}) {
  const router = useRouter();

  function navigate(delta: number) {
    let m = month + delta;
    let y = year;
    if (m > 12) { m = 1; y++; }
    if (m < 1)  { m = 12; y--; }
    router.push(`${basePath}?month=${m}&year=${y}`);
  }

  return (
    // Stretches across the controls row on phones (PageHeader).
    <div className="flex items-center gap-2 max-lg:flex-1">
      <Button variant="outline" size="icon-lg" aria-label="Previous month" onClick={() => navigate(-1)}>
        <ChevronLeftIcon className="size-5" />
      </Button>
      <span className="min-w-0 flex-1 text-center font-heading text-sm font-semibold lg:w-36 lg:flex-none">
        {MONTH_NAMES[month - 1]} {year}
      </span>
      <Button variant="outline" size="icon-lg" aria-label="Next month" onClick={() => navigate(1)}>
        <ChevronRightIcon className="size-5" />
      </Button>
    </div>
  );
}
