"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { PERIODIC_BUDGET_ITEM, PERIODIC_VAULT, setAsidePlan } from "@/lib/periodic-purchases";
import { detectAllPeriodicPurchases } from "@/lib/queries/periodic-purchases";

function revalidate() {
  revalidatePath("/expenses");
  revalidatePath("/vaults");
  revalidatePath("/overview");
}

/** Stop suggesting a periodic purchase (ADR-084); its history stays. */
export async function dismissPeriodicPurchase(key: string) {
  await db.periodicPurchaseDismissal.upsert({ where: { key }, create: { key }, update: {} });
  revalidate();
}

export async function undoPeriodicPurchaseDismissal(key: string) {
  await db.periodicPurchaseDismissal.deleteMany({ where: { key } });
  revalidate();
}

/**
 * Set aside for the given purchases (ADR-084): the "Periodic purchases" vault
 * (made if missing) gets one recurring expense per purchase, and each
 * category's "Periodic purchases" budget item grows by its monthly set-aside.
 * Amounts are worked out again here, never taken from the client.
 */
export async function setAsidePeriodicPurchases(keys: string[]) {
  const wanted = new Set(keys);
  const included = (await detectAllPeriodicPurchases()).filter((p) => wanted.has(p.key));
  if (included.length === 0) throw new Error("None of these purchases is periodic any more.");
  const plan = setAsidePlan(included, new Map(), 0);

  await db.$transaction(async (tx) => {
    const vault = await tx.vault.upsert({
      where: { name: PERIODIC_VAULT },
      create: { name: PERIODIC_VAULT, kind: "MANDATORY", goalType: "RECURRING", fundingCategoryId: plan.budgets[0].categoryId },
      update: { archivedAt: null },
    });
    // One left from an archived vault (same name and category) comes back, with its history.
    const stopped = await tx.recurringExpense.findMany({ where: { fundingVaultId: vault.id, active: false }, select: { id: true, name: true, appCategoryId: true } });
    for (const p of included) {
      const data = {
        name: p.name,
        estimatedAmount: Math.round(p.amount),
        cadenceMonths: p.everyMonths,
        nextDueDate: p.nextOn,
        appCategoryId: p.categoryId,
        fundingVaultId: vault.id,
        active: true,
        notes: `Every ~${p.everyMonths} months, found in ${p.category} (${p.buys} buys).`,
      };
      const old = stopped.find((r) => r.name === p.name && r.appCategoryId === p.categoryId);
      if (old) await tx.recurringExpense.update({ where: { id: old.id }, data });
      else await tx.recurringExpense.create({ data });
    }
    for (const b of plan.budgets) {
      const item = await tx.budgetItem.findFirst({ where: { appCategoryId: b.categoryId, name: PERIODIC_BUDGET_ITEM } });
      if (item) await tx.budgetItem.update({ where: { id: item.id }, data: { amount: item.amount + b.adds } });
      else await tx.budgetItem.create({ data: { appCategoryId: b.categoryId, name: PERIODIC_BUDGET_ITEM, amount: b.adds, budgetType: "FIXED" } });
    }
  });
  revalidate();
}
