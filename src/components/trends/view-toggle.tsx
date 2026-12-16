"use client";

import { startTransition, useOptimistic } from "react";
import { useRouter } from "next/navigation";
import { SegmentedControl } from "@/components/ds/form/segmented-control";

export type TrendsView = "pace" | "months";

const OPTIONS = [
  { value: "pace" as const, label: "Pace" },
  { value: "months" as const, label: "Months" },
];

/** Pace (default) or Months. Keeps the chosen wallet / period in the URL. */
export function TrendsViewToggle({ current, walletId, period }: { current: TrendsView; walletId?: string; period: number }) {
  const router = useRouter();
  // The pill moves on click; the URL (and `current`) catches up after navigation.
  const [shown, setShown] = useOptimistic(current);

  function select(view: TrendsView) {
    const params = new URLSearchParams({ view });
    if (view === "pace" && walletId) params.set("walletId", walletId);
    if (view === "months") params.set("period", String(period));
    startTransition(() => {
      setShown(view);
      router.push(`/trends?${params.toString()}`);
    });
  }

  return (
    <SegmentedControl
      value={shown}
      onChange={select}
      options={OPTIONS}
      size="sm"
      ariaLabel="Trends view"
      className="max-lg:flex-1"
    />
  );
}
