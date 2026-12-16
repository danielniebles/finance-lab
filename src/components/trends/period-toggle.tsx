"use client";

import { startTransition, useOptimistic } from "react";
import { useRouter } from "next/navigation";
import { SegmentedControl } from "@/components/ds/form/segmented-control";

export const TREND_PERIODS = [3, 6, 12] as const;

const OPTIONS = TREND_PERIODS.map((n) => ({ value: String(n), label: `${n} mo` }));

export function PeriodToggle({ current }: { current: number }) {
  const router = useRouter();
  // The pill moves on click; the URL (and `current`) catches up after navigation.
  const [shown, setShown] = useOptimistic(String(current));

  function select(period: string) {
    startTransition(() => {
      setShown(period);
      router.push(`?view=months&period=${period}`);
    });
  }

  return (
    <SegmentedControl
      value={shown}
      onChange={select}
      options={OPTIONS}
      size="sm"
      ariaLabel="Trend period"
      className="max-lg:flex-1"
    />
  );
}
