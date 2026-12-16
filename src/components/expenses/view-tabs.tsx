"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import { SegmentedControl } from "@/components/ds/form/segmented-control";
import { buildExpensesUrl, type ExpensesSearchParams } from "@/lib/build-expenses-url";

type View = "analysis" | "ledger";

type Props = {
  view: View;
  month: number;
  year: number;
  currentParams: ExpensesSearchParams;
};

const OPTIONS = [
  { value: "analysis" as const, label: "Analysis" },
  { value: "ledger" as const, label: "Ledger" },
];

// Analysis / Ledger on expenses/page.tsx (?view=analysis|ledger): the first
// header control (view · scope · primary). The same SegmentedControl as every
// other one-of-few switch, so each theme family draws it once. Below lg it
// takes the controls row's first line on its own.
export function ViewTabs({ view, month, year, currentParams }: Props) {
  const router = useRouter();
  // The pill moves on click; the URL (and `view`) catches up after navigation.
  const [shown, setShown] = useOptimistic(view);

  // Preserve every other param (walletId, groupBy, category, type, search) —
  // switching views should never drop the current filter.
  function navigate(next: View) {
    startTransition(() => {
      setShown(next);
      router.push(
        buildExpensesUrl(currentParams, { month: String(month), year: String(year), view: next }),
      );
    });
  }

  return (
    <SegmentedControl value={shown} onChange={navigate} options={OPTIONS} ariaLabel="Expenses view" className="max-lg:basis-full lg:w-auto lg:min-w-48" />
  );
}
