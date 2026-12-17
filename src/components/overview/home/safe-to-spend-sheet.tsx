"use client";

import { ChevronRightIcon, SafeToSpendIcon } from "@/lib/icons";
import Link from "next/link";
import { useState } from "react";
import { PayBills } from "@/components/bills/pay-bills";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { PayBillsData } from "./safe-to-spend-panel";

/**
 * Phone-only (ADR-067): the breakdown moves into a bottom sheet behind a
 * "How it's worked out" button, so the Home card stays short. `children` is
 * the server-rendered breakdown.
 */
export function SafeToSpendSheet({
  period,
  payBills,
  children,
}: {
  period: string;
  /** Opens the same Pay bills dialog as Home's insight (ADR-052). */
  payBills: PayBillsData;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="lg" className="h-11 w-full gap-2 md:hidden" onClick={() => setOpen(true)}>
        How it&apos;s worked out
        <ChevronRightIcon aria-hidden="true" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="top-24 gap-0 rounded-t-3xl bg-card p-0">
          <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-border" />
          <SheetHeader className="px-5 pt-3 pb-2">
            <SheetTitle className="flex items-center gap-2 font-heading text-lg font-semibold">
              <SafeToSpendIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              How it&apos;s worked out
            </SheetTitle>
            <SheetDescription>Until payday · {period}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          <div className="flex gap-2.5 border-t border-border/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <Link href="/chat" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 flex-1")}>
              Ask Advisor
            </Link>
            <PayBills
              data={payBills.bills}
              walletOptions={payBills.walletOptions}
              className={cn(buttonVariants({ size: "lg" }), "h-12 flex-1")}
            >
              Pay bills
            </PayBills>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
