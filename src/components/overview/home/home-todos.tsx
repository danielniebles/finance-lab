"use client";

import Link from "next/link";
import { useState } from "react";
import { PayBills } from "@/components/bills/pay-bills";
import { BudgetDialog } from "@/components/cost-plan/budget-dialog";
import { PlanCostsDialog } from "@/components/cost-plan/plan-costs-dialog";
import type { PlanReview } from "@/components/cost-plan/to-plan";
import { SectionHeader } from "@/components/ds";
import { Button, buttonVariants } from "@/components/ui/button";
import { RecurringPayDialog } from "@/components/vaults/recurring-pay-dialog";
import type { BudgetGap, HomeTodo } from "@/lib/home-plan";
import type { RecurringExpenseRow } from "@/lib/queries/recurring";
import type { VaultWithMetrics } from "@/lib/queries/vaults";
import { cn } from "@/lib/utils";
import { DetailText } from "./detail-text";
import { Panel } from "./panel";
import type { PayBillsData } from "./safe-to-spend-panel";
import { TodoRow } from "./todo-row";

const BUTTON = cn(buttonVariants({ variant: "outline" }), "max-sm:h-11");

type OpenDialog = { kind: "pay"; expenseId: string } | { kind: "budget" } | { kind: "plan" } | null;

function TodoAction({ todo, payBills, onOpen }: { todo: HomeTodo; payBills: PayBillsData; onOpen: (d: OpenDialog) => void }) {
  const { action } = todo;
  if (action.kind === "link") {
    return (
      <Link href={action.href} aria-label={`${action.label}: ${todo.title}`} className={BUTTON}>
        {action.label}
      </Link>
    );
  }
  if (action.kind === "pay-bills") {
    return (
      <PayBills data={payBills.bills} walletOptions={payBills.walletOptions} className={cn(BUTTON, "cursor-pointer")}>
        Pay
      </PayBills>
    );
  }
  const pay = action.kind === "pay-recurring";
  const target: OpenDialog = pay ? { kind: "pay", expenseId: action.expenseId } : { kind: action.kind === "plan-costs" ? "plan" : "budget" };
  return (
    <Button variant="outline" className="max-sm:h-11" aria-label={pay ? todo.title : `Review: ${todo.title}`} onClick={() => onOpen(target)}>
      {pay ? "Pay" : "Review"}
    </Button>
  );
}

/** Home's to-do list (ADR-092): what needs the user before payday. A row leaves once it's done. */
export function HomeTodos({
  todos,
  payBills,
  recurring,
  recurringVaults,
  budgetGap,
  review,
  planHref,
}: {
  todos: HomeTodo[];
  payBills: PayBillsData;
  recurring: RecurringExpenseRow[];
  recurringVaults: VaultWithMetrics[];
  budgetGap: BudgetGap | null;
  review: PlanReview;
  planHref: string;
}) {
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const close = () => setDialog(null);
  const payingId = dialog?.kind === "pay" ? dialog.expenseId : null;
  return (
    <Panel className="flex flex-col gap-2">
      <SectionHeader title="To do before payday" />
      <ul className="flex flex-col">
        {todos.map((t) => (
          <TodoRow key={t.key} title={t.title} detail={<DetailText parts={t.detail} />} action={<TodoAction todo={t} payBills={payBills} onOpen={setDialog} />} />
        ))}
      </ul>
      {todos.length === 0 && <p className="pb-2 text-sm text-muted-foreground">Nothing needs you right now.</p>}
      <RecurringPayDialog expense={recurring.find((r) => r.id === payingId) ?? null} items={recurring} recurringVaults={recurringVaults} onClose={close} />
      {dialog?.kind === "budget" && budgetGap && <BudgetDialog gap={budgetGap} review={review} onClose={close} />}
      {dialog?.kind === "plan" && <PlanCostsDialog review={review} planHref={planHref} onClose={close} />}
    </Panel>
  );
}
