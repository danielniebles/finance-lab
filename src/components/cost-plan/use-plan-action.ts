"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { undoCostPlan, type PlanUndo } from "@/lib/actions/cost-plan";

type Result = { error?: string; undo?: PlanUndo[] };

/** Long enough to read what was saved and take it back. */
export const UNDO_TOAST_MS = 10_000;

const FAILED = "Couldn't save it. Try again.";

async function undo(steps: PlanUndo[]) {
  try {
    const res = await undoCostPlan(steps);
    if (res.error) toast.error(res.error);
    else toast.success("Undone");
  } catch {
    toast.error("Couldn't undo it. Try again.");
  }
}

/** Runs a change to the plan: its error stays in the form, its success is a toast with Undo. */
export function usePlanAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<Result>, done: string, onDone?: () => void) =>
    startTransition(async () => {
      setError(null);
      try {
        const res = await action();
        if (res.error) return setError(res.error);
        const steps = res.undo ?? [];
        toast.success(done, steps.length > 0 ? { duration: UNDO_TOAST_MS, action: { label: "Undo", onClick: () => void undo(steps) } } : undefined);
        onDone?.();
      } catch {
        setError(FAILED);
      }
    });
  return { run, pending, error };
}
