"use client";

import { ChevronRightIcon, SafeToSpendIcon } from "@/lib/icons";
import Link from "next/link";
import { useState } from "react";
import { PayBills } from "@/components/bills/pay-bills";
import { FormDialog, FormFooter } from "@/components/ds";
import { Button, buttonVariants } from "@/components/ui/button";
import type { PayBillsData } from "./safe-to-spend-panel";

/**
 * The breakdown behind "How it's worked out", so the Home card stays short
 * (ADR-067, ADR-092): a centred dialog, or a bottom sheet on phones, only as
 * tall as its content. `children` is the server-rendered breakdown.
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
      <Button variant="outline" size="lg" className="mt-auto h-11 gap-2 self-start max-sm:w-full" onClick={() => setOpen(true)}>
        How it&apos;s worked out
        <ChevronRightIcon aria-hidden="true" />
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={
          <span className="flex items-center gap-2">
            <SafeToSpendIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            How it&apos;s worked out
          </span>
        }
        description={`Until payday · ${period}`}
        size="lg"
        footer={
          <FormFooter>
            <Link href="/chat" className={buttonVariants({ variant: "outline" })}>
              Ask Advisor
            </Link>
            <PayBills data={payBills.bills} walletOptions={payBills.walletOptions} className={buttonVariants()}>
              Pay bills
            </PayBills>
          </FormFooter>
        }
      >
        <div>{children}</div>
      </FormDialog>
    </>
  );
}
