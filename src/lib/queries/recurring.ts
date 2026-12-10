import { db } from "@/lib/db";
import { monthlySetAside, monthsUntilDue, isDueInMonth } from "@/lib/recurring-utils";
import { financialMonthYear } from "@/lib/financial-period-utils";
import { vaultCoverage } from "@/lib/vault-allocation";
import { toEnvelopeItems } from "@/lib/queries/vault-envelopes";

// ─── Types ────────────────────────────────────────────────────────────────────

export type RecurringExpenseRow = {
  id: string;
  name: string;
  estimatedAmount: number;
  cadenceMonths: number;
  nextDueDate: Date;
  /** Legacy free-text label (ADR-050); prefer appCategoryId / categoryName. */
  category: string | null;
  appCategoryId: string | null;
  /** Linked category's name, else the legacy label. */
  categoryName: string | null;
  notes: string | null;
  fundingVaultId: string | null;
  fundingVaultName: string | null;
  /** Manual place in the funding vault's coverage order (null = by due date). */
  vaultPriority: number | null;
  /** What its funding vault covers for it: its envelope plus unassigned money reaching it (0 without a vault). */
  covered: number;
  /** Its envelope in the funding vault (sum of its earmarks there, ADR-072). */
  earmarked: number;
  /** Deposited into its envelope this financial month. */
  receivedThisMonth: number;
  monthsUntilDue: number;
  setAsideThisMonth: number;
  dueThisMonth: boolean;
  status: "Funded" | "Underfunded" | "DueSoon" | "Overdue";
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isOverdue(nextDueDate: Date, month: number, year: number, startDay: number): boolean {
  const { month: dMonth, year: dYear } = financialMonthYear(nextDueDate, startDay);
  return dYear < year || (dYear === year && dMonth < month);
}

function recurringStatus(overdue: boolean, dueInMonth: boolean, funded: boolean): RecurringExpenseRow["status"] {
  if (overdue) return "Overdue";
  if (dueInMonth) return "DueSoon";
  return funded ? "Funded" : "Underfunded";
}

type Line = { covered: number; setAside: number; earmarked: number; receivedThisMonth: number };

/** An expense without a funding vault: nothing covered, its plain monthly set-aside. */
function noVaultLine(estimatedAmount: number, dueDate: Date, period: { month: number; year: number; startDay: number }): Line {
  const setAside = monthlySetAside(estimatedAmount, dueDate, period.month, period.year, period.startDay);
  return { covered: 0, setAside, earmarked: 0, receivedThisMonth: 0 };
}

// ─── Query ────────────────────────────────────────────────────────────────────

/**
 * All active recurring expenses with computed set-aside + status for the
 * given (month, year) — interpreted as a financial month per
 * FINANCIAL_MONTH_START_DAY, matching the Expenses module's convention.
 */
export async function getRecurringExpenses(
  month: number,
  year: number,
): Promise<{
  items: RecurringExpenseRow[];
  totalSetAsideThisMonth: number;
  dueThisMonth: RecurringExpenseRow[];
  next90Days: RecurringExpenseRow[];
}> {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);

  const rows = await db.recurringExpense.findMany({
    where: { active: true },
    orderBy: { nextDueDate: "asc" },
    include: {
      fundingVault: { select: { id: true, name: true, entries: { select: { amount: true } } } },
      appCategory: { select: { name: true } },
      earmarks: { select: { amount: true, vaultEntry: { select: { vaultId: true, date: true } } } },
    },
  });

  // Each vault's money in per-expense envelopes (ADR-072).
  const period = { month, year, startDay };
  const lineById = new Map<string, Line>();
  for (const vaultId of new Set(rows.map((r) => r.fundingVaultId).filter((id): id is string => !!id))) {
    const siblings = rows.filter((r) => r.fundingVaultId === vaultId);
    const entries = siblings[0].fundingVault?.entries ?? [];
    const balance = entries.reduce((sum, e) => sum + e.amount, 0);
    const { lines } = vaultCoverage(balance, toEnvelopeItems(vaultId, siblings, period), period);
    for (const line of lines) lineById.set(line.id, line);
  }

  const items: RecurringExpenseRow[] = rows.map((r) => {
    const dueDate = r.nextDueDate;
    const dueInMonth = isDueInMonth(dueDate, month, year, startDay);
    const line = lineById.get(r.id) ?? noVaultLine(r.estimatedAmount, dueDate, period);
    const status = recurringStatus(
      isOverdue(dueDate, month, year, startDay),
      dueInMonth,
      !!r.fundingVaultId && line.covered >= r.estimatedAmount - 0.5,
    );

    return {
      id: r.id,
      name: r.name,
      estimatedAmount: r.estimatedAmount,
      cadenceMonths: r.cadenceMonths,
      nextDueDate: dueDate,
      category: r.category,
      appCategoryId: r.appCategoryId,
      categoryName: r.appCategory?.name ?? r.category,
      notes: r.notes,
      fundingVaultId: r.fundingVaultId,
      fundingVaultName: r.fundingVault?.name ?? null,
      vaultPriority: r.vaultPriority,
      covered: line.covered,
      earmarked: line.earmarked,
      receivedThisMonth: line.receivedThisMonth,
      monthsUntilDue: monthsUntilDue(dueDate, month, year, startDay),
      setAsideThisMonth: line.setAside,
      dueThisMonth: dueInMonth,
      status,
    };
  });

  const totalSetAsideThisMonth = items.reduce((s, i) => s + i.setAsideThisMonth, 0);
  const dueThisMonth = items.filter((i) => i.dueThisMonth || i.status === "Overdue");

  // next90Days: items with nextDueDate within 90 days from today
  const now = new Date();
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() + 90);
  const next90Days = items.filter(
    (i) => i.nextDueDate >= now && i.nextDueDate <= cutoff,
  );

  return { items, totalSetAsideThisMonth, dueThisMonth, next90Days };
}
