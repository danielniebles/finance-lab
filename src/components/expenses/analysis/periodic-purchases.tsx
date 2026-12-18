"use client";

import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { Money } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { dismissPeriodicPurchase, setAsidePeriodicPurchases, undoPeriodicPurchaseDismissal } from "@/lib/actions/periodic-purchases";
import { MONTH_NAMES } from "@/lib/format";
import { CloseIcon, UndoIcon } from "@/lib/icons";
import { setAsidePlan, type PeriodicPurchase } from "@/lib/periodic-purchases";
import { cn } from "@/lib/utils";

const LABEL = "font-heading text-xs font-semibold tracking-wider text-muted-foreground uppercase";

export type PeriodicPurchasesData = {
  suggested: PeriodicPurchase[];
  dismissed: PeriodicPurchase[];
  vault: { id: string; purchases: number; monthly: number } | null;
  /** Σ budget items per category id. */
  budgets: Record<string, number>;
  categories: string[];
};

function every(months: number): string {
  return months === 1 ? "every month" : `every ${months} mo`;
}

function nextLabel(date: Date): string {
  return `≈ ${MONTH_NAMES[new Date(date).getUTCMonth()].slice(0, 3)}`;
}

function Row({ p, dismissed, pending, onToggle }: { p: PeriodicPurchase; dismissed?: boolean; pending: boolean; onToggle: () => void }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-0.5 border-b border-border/60 py-2.5 text-sm last:border-b-0">
      <span className={cn("truncate font-medium", dismissed && "text-muted-foreground line-through")}>{p.name}</span>
      <span className="text-right">
        <Money value={p.monthly} className={dismissed ? "text-muted-foreground" : undefined} />
        <span className="text-xs text-muted-foreground"> / mo</span>
      </span>
      <span className="row-span-2">
        {dismissed ? (
          <Button variant="ghost" size="sm" className="min-h-11" disabled={pending} onClick={onToggle}>
            <UndoIcon /> Undo
          </Button>
        ) : (
          <Button variant="ghost" size="icon" className="size-11" aria-label={`Don't include ${p.name}`} disabled={pending} onClick={onToggle}>
            <CloseIcon />
          </Button>
        )}
      </span>
      <span className="text-xs text-muted-foreground">
        {dismissed ? (
          "Not included · won't be suggested again"
        ) : (
          <>
            {p.category} · ~<Money value={p.amount} /> {every(p.everyMonths)}
          </>
        )}
      </span>
      <span className="text-right text-xs text-muted-foreground">{dismissed ? "" : nextLabel(p.nextOn)}</span>
    </li>
  );
}

function Effect({ data, plannedToSave, pending, onCreate }: { data: PeriodicPurchasesData; plannedToSave: number; pending: boolean; onCreate: () => void }) {
  const plan = setAsidePlan(data.suggested, new Map(Object.entries(data.budgets)), plannedToSave);
  const total = data.suggested.length + data.dismissed.length;
  return (
    <div className="flex flex-col gap-4 rounded-xl bg-muted/40 p-4 sm:p-5">
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-semibold">Set aside each month</span>
          <Money value={plan.monthly} className="text-2xl font-semibold" />
        </div>
        <span className="text-xs text-muted-foreground">
          {data.suggested.length} of {total} purchases · fund it from Vaults or with each income split
        </span>
      </div>
      <div className="flex flex-col gap-1.5 text-sm">
        <span className={LABEL}>What changes</span>
        {plan.budgets.map((b) => (
          <div key={b.categoryId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <span className="text-muted-foreground">{b.category} budget</span>
            <span className="text-right">
              <Money value={b.budget} className="text-muted-foreground" /> → <Money value={b.budget + b.adds} />
            </span>
          </div>
        ))}
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <span className="text-muted-foreground">Planned to save</span>
          <span className="text-right">
            <Money value={plan.plannedBefore} className="text-muted-foreground" /> → <Money value={plan.plannedAfter} tone="caution" />
          </span>
        </div>
        <span className="pt-1 text-xs text-muted-foreground">
          Each month&apos;s set-aside counts in its category, so the budget holds it every month. Purchases paid from the
          vault don&apos;t count again.
        </span>
      </div>
      <Button className="min-h-11 self-start" disabled={pending} onClick={onCreate}>
        {data.vault ? `Add ${data.suggested.length} to "Periodic purchases"` : `Create vault "Periodic purchases"`}
      </Button>
    </div>
  );
}

// Blocks view (ADR-084): Essentials bought every one to four months, with
// their monthly set-aside and what a vault for them changes in the plan.
export function PeriodicPurchasesCard({ data, plannedToSave }: { data: PeriodicPurchasesData; plannedToSave: number }) {
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<void>, error: string, done?: string) =>
    startTransition(async () => {
      try {
        await action();
        if (done) toast.success(done);
      } catch {
        toast.error(error);
      }
    });
  if (data.suggested.length === 0 && data.dismissed.length === 0 && !data.vault) return null;
  return (
    <section aria-label="Set aside for periodic purchases" className="flex flex-col gap-5 rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex max-w-2xl flex-col gap-1">
          <h2 className="font-heading text-base font-semibold">Set aside for periodic purchases</h2>
          <p className="text-xs text-muted-foreground">
            These repeat every 1–4 months. Put a little in a vault each month and pay them from it, so the month they land
            doesn&apos;t run over and the money isn&apos;t left in the spending wallet.
          </p>
        </div>
        {data.categories.length > 0 && (
          <span className="text-xs text-muted-foreground">Found in {new Intl.ListFormat("en").format(data.categories)} · last 12 months</span>
        )}
      </div>
      {data.vault && (
        <p className="text-sm text-muted-foreground">
          The <Link href="/vaults" className="text-foreground underline underline-offset-2">Periodic purchases vault</Link>{" "}
          holds {data.vault.purchases} {data.vault.purchases === 1 ? "purchase" : "purchases"} ·{" "}
          <Money value={data.vault.monthly} className="text-foreground" /> a month.
        </p>
      )}
      {(data.suggested.length > 0 || data.dismissed.length > 0) && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <ul className="flex flex-col">
            {data.suggested.map((p) => (
              <Row key={p.key} p={p} pending={pending} onToggle={() => run(() => dismissPeriodicPurchase(p.key), "Couldn't leave it out. Try again.")} />
            ))}
            {data.dismissed.map((p) => (
              <Row key={p.key} p={p} dismissed pending={pending} onToggle={() => run(() => undoPeriodicPurchaseDismissal(p.key), "Couldn't undo. Try again.")} />
            ))}
          </ul>
          {data.suggested.length > 0 && (
            <Effect
              data={data}
              plannedToSave={plannedToSave}
              pending={pending}
              onCreate={() =>
                run(
                  () => setAsidePeriodicPurchases(data.suggested.map((p) => p.key)),
                  "Couldn't set them aside. Try again.",
                  `Set aside for ${data.suggested.length} periodic ${data.suggested.length === 1 ? "purchase" : "purchases"}`,
                )
              }
            />
          )}
        </div>
      )}
    </section>
  );
}
