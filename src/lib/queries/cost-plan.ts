import { db } from "@/lib/db";
import { costsToReplan, mergeCandidates, soonestFirst, type CostCandidate, type LeftOutCost, type RestingCost } from "@/lib/cost-candidates";
import { COST_ROW, type CostPlan, type PlanPrima } from "@/lib/cost-plan";
import { appToday } from "@/lib/financial-period-utils";
import { dayValue, occurrenceDates } from "@/lib/income-display";
import { detectAllPeriodicPurchases } from "@/lib/queries/periodic-purchases";
import { detectAllYearlyCosts } from "@/lib/queries/yearly-costs";
import { purchaseOf } from "@/lib/periodic-purchases";
import { costKey, isPlanned, YEARLY_KEY_PREFIX } from "@/lib/yearly-costs";

// The plan for costs that come back (ADR-093): what's planned, when each
// prima lands, and what the history shows that isn't planned yet. The rules
// live in lib/cost-plan.ts and lib/cost-candidates.ts.

/** Primas read this far ahead: the next one and the two after it. */
const PRIMA_MONTHS = 19;

type PrimaSchedule = Awaited<ReturnType<typeof loadPrimas>>[number];

function loadPrimas(today: Date) {
  return db.incomeSchedule.findMany({
    where: { kind: "PRIMA", OR: [{ endedOn: null }, { endedOn: { gt: today } }] },
    orderBy: { firstDate: "asc" },
    include: {
      wallet: { select: { id: true, name: true, accountId: true, isSavings: true } },
      receipts: { select: { dueOn: true } },
      rules: { where: { name: { not: null } }, orderBy: { sortOrder: "asc" } },
    },
  });
}

/** Primas not received or skipped yet, from today on. */
function upcomingPrimas(schedules: PrimaSchedule[], today: Date): PlanPrima[] {
  const to = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + PRIMA_MONTHS, today.getUTCDate());
  return schedules
    .flatMap((s) => {
      const settled = new Set(s.receipts.map((r) => dayValue(r.dueOn)));
      return occurrenceDates({ ...s, accountId: s.wallet.accountId }, today.getTime(), to)
        .filter((d) => !settled.has(dayValue(d)))
        .map((dueOn) => ({ scheduleId: s.id, name: s.name, amount: s.amount, dueOn }));
    })
    .sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime());
}

export type SavingsWallet = { id: string; name: string };

/** Where savings go: the wallet the prima lands in when it's a savings one, else the first savings wallet. */
async function savingsWallet(primas: PrimaSchedule[]): Promise<SavingsWallet | null> {
  const landing = primas.find((p) => p.wallet.isSavings)?.wallet;
  if (landing) return { id: landing.id, name: landing.name };
  return db.wallet.findFirst({ where: { isSavings: true, isSpending: false }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } });
}

export type LoadedCostPlan = CostPlan & { savings: SavingsWallet | null };

/** Planned costs, the vaults that hold them, and the primas ahead. */
export async function getCostPlan(now: Date = new Date()): Promise<LoadedCostPlan> {
  const today = appToday(now);
  const [expenses, vaults, primas] = await Promise.all([
    db.recurringExpense.findMany({
      where: { active: true },
      orderBy: { nextDueDate: "asc" },
      include: { fundingVault: { select: { name: true, archivedAt: true } }, earmarks: { select: { amount: true, vaultEntry: { select: { vaultId: true } } } } },
    }),
    db.vault.findMany({
      where: { archivedAt: null, goalType: "RECURRING" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, entries: { select: { amount: true } } },
    }),
    loadPrimas(today),
  ]);
  return {
    costs: expenses.map((e) => ({
      // An archived vault can't take money: the cost needs a new one.
      ...(e.fundingVault && !e.fundingVault.archivedAt ? { vaultId: e.fundingVaultId, vaultName: e.fundingVault.name } : { vaultId: null, vaultName: null }),
      id: e.id,
      name: e.name,
      amount: e.estimatedAmount,
      everyMonths: e.cadenceMonths,
      nextOn: e.nextDueDate,
      categoryId: e.appCategoryId,
      earmarked: e.earmarks.filter((m) => m.vaultEntry.vaultId === e.fundingVaultId).reduce((s, m) => s + m.amount, 0),
      vaultPriority: e.vaultPriority,
      inBudget: e.inBudget,
    })),
    payments: primas.flatMap((p) => p.rules.map((r) => ({ id: r.id, name: r.name ?? "", amount: r.amount ?? 0, categoryId: r.appCategoryId, found: null }))),
    vaults: vaults.map((v) => ({ id: v.id, name: v.name, balance: v.entries.reduce((s, e) => s + e.amount, 0) })),
    primas: upcomingPrimas(primas, today),
    savings: await savingsWallet(primas),
  };
}

export type CostReview = {
  plan: LoadedCostPlan;
  toPlan: CostCandidate[];
  leftOut: LeftOutCost[];
  /** Σ budget items per category id. */
  budgets: Record<string, number>;
};

/** Costs out of the plan: taken out by the user (with a dismissal), or left without a vault. */
async function restingCosts(): Promise<RestingCost[]> {
  const rows = await db.recurringExpense.findMany({
    where: { active: false },
    orderBy: { nextDueDate: "asc" },
    include: { appCategory: { select: { name: true } } },
  });
  return rows.map((e) => ({
    id: e.id,
    name: e.name,
    amount: e.estimatedAmount,
    everyMonths: e.cadenceMonths,
    nextOn: e.nextDueDate,
    categoryId: e.appCategoryId,
    category: e.appCategory?.name ?? null,
    inBudget: e.inBudget,
  }));
}

type Known = { name: string; categoryId: string | null; nextDueDate: Date };

/** A frequent purchase already in the plan, by name (as a note or a tag) and category. */
function frequentKeys(known: Known[]): Set<string> {
  return new Set(
    known.flatMap((e) => {
      if (!e.categoryId) return [];
      const asNote = purchaseOf({ categoryId: e.categoryId, tags: [], note: e.name });
      const asTag = purchaseOf({ categoryId: e.categoryId, tags: [e.name.replace(/\s+/g, "-")], note: null });
      return [asNote?.key, asTag?.key].filter((k): k is string => !!k);
    }),
  );
}

/** The plan plus what the history shows: costs to plan, and the ones left out. */
export async function getCostReview(): Promise<CostReview> {
  const [plan, periodic, yearly, dismissals, budgetItems, resting] = await Promise.all([
    getCostPlan(),
    detectAllPeriodicPurchases(),
    detectAllYearlyCosts(),
    db.periodicPurchaseDismissal.findMany({ select: { key: true } }),
    db.budgetItem.groupBy({ by: ["appCategoryId"], _sum: { amount: true } }),
    restingCosts(),
  ]);
  const dismissed = new Set(dismissals.map((d) => d.key));
  const out = resting.filter((c) => dismissed.has(`${COST_ROW}${c.id}`));
  const known: Known[] = [
    ...[...plan.costs, ...resting].map((c) => ({ name: c.name, categoryId: c.categoryId, nextDueDate: c.nextOn })),
  ];
  const frequent = frequentKeys(known);
  const payments = plan.payments.map((p) => p.name);
  const vaults = plan.vaults.map((v) => ({
    id: v.id,
    name: v.name,
    categoryIds: plan.costs.filter((c) => c.vaultId === v.id).flatMap((c) => c.categoryId ?? []),
  }));
  const replan = costsToReplan(resting, [...plan.costs.map((c) => c.name), ...payments], dismissed, vaults, appToday());
  const found = mergeCandidates(
    periodic.filter((p) => !frequent.has(p.key)),
    yearly.filter((c) => !isPlanned(c, known, payments)),
    vaults,
  );
  const inHistory = (name: string) => yearly.find((c) => c.key === `${YEARLY_KEY_PREFIX}${costKey(name)}`);
  return {
    plan: {
      ...plan,
      payments: plan.payments.map((p) => {
        const seen = inHistory(p.name);
        return { ...p, found: seen?.everyMonths === 12 ? { everyMonths: 12, nextOn: seen.nextOn } : null };
      }),
    },
    toPlan: soonestFirst([...replan, ...found.filter((c) => !dismissed.has(c.key))]),
    leftOut: [
      ...out.map((c) => ({ key: `${COST_ROW}${c.id}`, name: c.name, amount: c.amount, everyMonths: c.everyMonths })),
      ...found.filter((c) => dismissed.has(c.key)).map(({ key, name, amount, everyMonths }) => ({ key, name, amount, everyMonths })),
    ],
    budgets: Object.fromEntries(budgetItems.map((b) => [b.appCategoryId, b._sum.amount ?? 0])),
  };
}
