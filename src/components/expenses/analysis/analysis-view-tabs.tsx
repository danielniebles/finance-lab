"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import { SegmentedControl } from "@/components/ds/form/segmented-control";
import { buildExpensesUrl, type ExpensesSearchParams } from "@/lib/build-expenses-url";

export type AnalysisView = "blocks" | "categories";

const OPTIONS = [
  { value: "categories" as const, label: "Categories" },
  { value: "blocks" as const, label: "Blocks" },
];

// Categories (default) / Blocks inside Analysis (?analysis=blocks, ADR-082).
// Keeps month, wallet and view; leaving Categories drops its block filter.
export function AnalysisViewTabs({ view, currentParams }: { view: AnalysisView; currentParams: ExpensesSearchParams }) {
  const router = useRouter();
  const [shown, setShown] = useOptimistic(view);

  function navigate(next: AnalysisView) {
    startTransition(() => {
      setShown(next);
      router.push(buildExpensesUrl(currentParams, { view: "analysis", analysis: next === "blocks" ? "blocks" : undefined, block: next === "blocks" ? undefined : currentParams.block }));
    });
  }

  return <SegmentedControl value={shown} onChange={navigate} options={OPTIONS} ariaLabel="Analysis view" size="sm" />;
}
