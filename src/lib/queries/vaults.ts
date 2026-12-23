import { db } from "@/lib/db";
import { vaultOrigin, type VaultOrigin } from "@/lib/vault-money";
import { VaultKind, VaultGoalType } from "@/generated/prisma";
import {
  classifyVault,
  computeVaultMetrics,
  VaultStatus,
  type VaultPeriod,
} from "@/lib/vault-utils";
import { vaultCoverage, type CoverageLine, type EnvelopeItem } from "@/lib/vault-allocation";
import { financialMonthYear } from "@/lib/financial-period-utils";
import { currentFinancialPeriod, EXPENSES_WITH_EARMARKS, toEnvelopeItems } from "@/lib/queries/vault-envelopes";

// ─── Types ────────────────────────────────────────────────────────────────────

export type VaultEntryRow = {
  id: string;
  amount: number;
  date: Date;
  notes: string | null;
  createdAt: Date;
  sourceAccountId: string | null;
  sourceAccountName: string | null;
};

/** One recurring expense's envelope in its funding vault (ADR-072). */
export type VaultCoverageRow = CoverageLine<EnvelopeItem & { appCategoryId: string | null }>;

export type VaultWithMetrics = {
  id: string;
  name: string;
  kind: VaultKind;
  goalType: VaultGoalType;
  targetAmount: number | null;
  targetDate: Date | null;
  color: string | null;
  notes: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  entries: VaultEntryRow[];
  // Computed fields
  balance: number;
  remaining: number;
  monthsLeft: number;
  requiredThisMonth: number;
  progressPct: number | null;
  status: VaultStatus;
  contributedThisMonth: number;
  /** Category its contributions are recorded under when no expense gives one. */
  fundingCategoryId: string | null;
  /** RECURRING: its active expenses in coverage order, with their share of the balance. */
  coverage: VaultCoverageRow[];
  /** Where its balance came from, for giving it back (ADR-094). */
  origin: VaultOrigin;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sumEntries(entries: { amount: number }[]): number {
  return entries.reduce((acc, e) => acc + e.amount, 0);
}

function sumEntriesInMonth(
  entries: { amount: number; date: Date }[],
  period: VaultPeriod,
): number {
  const { month, year, startDay = 1 } = period;
  return entries
    .filter((e) => {
      const { month: eMonth, year: eYear } = financialMonthYear(new Date(e.date), startDay);
      return eMonth === month && eYear === year;
    })
    .reduce((acc, e) => acc + e.amount, 0);
}

/** RECURRING: per-expense envelopes + what's still needed this month. */
function recurringCoverage(
  vaultId: string,
  balance: number,
  expenses: Parameters<typeof toEnvelopeItems>[1],
  period: VaultPeriod,
) {
  return vaultCoverage(balance, toEnvelopeItems(vaultId, expenses, period), period);
}

// ─── Queries ──────────────────────────────────────────────────────────────────

/**
 * All vaults with computed balance + metrics for the current financial month
 * (per FINANCIAL_MONTH_START_DAY, matching the Expenses module's convention).
 * Excludes archived vaults by default.
 */
export async function getVaults(
  opts?: { includeArchived?: boolean },
): Promise<VaultWithMetrics[]> {
  const period = currentFinancialPeriod();

  const rows = await db.vault.findMany({
    where: opts?.includeArchived ? undefined : { archivedAt: null },
    orderBy: { createdAt: "asc" },
    include: {
      entries: {
        orderBy: { date: "desc" },
        include: {
          sourceAccount: { select: { id: true, name: true } },
          transaction: { select: { walletId: true, appCategoryId: true } },
        },
      },
      recurringExpenses: EXPENSES_WITH_EARMARKS,
    },
  });

  return rows.map((r) => {
    const balance = sumEntries(r.entries);
    const contributedThisMonth = sumEntriesInMonth(r.entries, period);

    const vaultShape = {
      goalType: r.goalType as "FIXED_DEADLINE" | "OPEN_ENDED" | "RECURRING",
      targetAmount: r.targetAmount,
      targetDate: r.targetDate,
    };

    // RECURRING: still needed this month, netted per linked expense (ADR-070).
    const coverage = r.goalType === "RECURRING" ? recurringCoverage(r.id, balance, r.recurringExpenses, period) : null;
    const recurringRequired = coverage?.stillNeeded;

    const metrics = computeVaultMetrics(vaultShape, balance, period, recurringRequired);
    const status = classifyVault(vaultShape, balance, contributedThisMonth, period, metrics.requiredThisMonth);

    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      goalType: r.goalType,
      targetAmount: r.targetAmount,
      targetDate: r.targetDate,
      color: r.color,
      notes: r.notes,
      archivedAt: r.archivedAt,
      createdAt: r.createdAt,
      entries: r.entries.map((e) => ({
        id: e.id,
        amount: e.amount,
        date: e.date,
        notes: e.notes,
        createdAt: e.createdAt,
        sourceAccountId: e.sourceAccountId,
        sourceAccountName: e.sourceAccount?.name ?? null,
      })),
      balance,
      remaining: metrics.remaining,
      monthsLeft: metrics.monthsLeft,
      requiredThisMonth: metrics.requiredThisMonth,
      progressPct: metrics.progressPct,
      status,
      contributedThisMonth,
      fundingCategoryId: r.fundingCategoryId,
      coverage: coverage?.lines ?? [],
      origin: vaultOrigin(r.entries),
    };
  });
}

// ─── Vault obligations ────────────────────────────────────────────────────────

export type VaultObligationItem = {
  id: string;
  name: string;
  kind: VaultKind;
  goalType: VaultGoalType;
  requiredThisMonth: number;
  contributedThisMonth: number;
  stillNeeded: number;
  /** The part asked every month: a goal's, or costs in a monthly budget. Costs covered by date aren't in it (ADR-093). */
  monthlyNeeded: number;
  status: VaultStatus;
  progressPct: number | null;
};

export type VaultObligations = {
  vaults: VaultObligationItem[];
  totalRequired: number;
  totalStillNeeded: number;
  mandatoryStillNeeded: number;
};

/**
 * Per-vault obligation for a specific (financial) month — powers the banner
 * and the agent's read tool. Only includes active (non-archived)
 * FIXED_DEADLINE and RECURRING vaults.
 */
export async function getVaultObligations(
  month: number,
  year: number,
): Promise<VaultObligations> {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const period: VaultPeriod = { month, year, startDay };

  const rows = await db.vault.findMany({
    where: {
      archivedAt: null,
      goalType: { in: ["FIXED_DEADLINE", "RECURRING"] },
    },
    orderBy: { createdAt: "asc" },
    include: {
      entries: true,
      recurringExpenses: EXPENSES_WITH_EARMARKS,
    },
  });

  const vaults: VaultObligationItem[] = rows.map((r) => {
    const balance = sumEntries(r.entries);
    const contributedThisMonth = sumEntriesInMonth(r.entries, period);

    const vaultShape = {
      goalType: r.goalType as "FIXED_DEADLINE" | "OPEN_ENDED" | "RECURRING",
      targetAmount: r.targetAmount,
      targetDate: r.targetDate,
    };

    const coverage = r.goalType === "RECURRING" ? recurringCoverage(r.id, balance, r.recurringExpenses, period) : null;
    const recurringRequired = coverage?.stillNeeded;

    const metrics = computeVaultMetrics(vaultShape, balance, period, recurringRequired);
    const status = classifyVault(vaultShape, balance, contributedThisMonth, period, metrics.requiredThisMonth);

    // RECURRING's requiredThisMonth is already what's left after this
    // month's deposits, so subtracting contributedThisMonth would double-count.
    const stillNeeded =
      r.goalType === "RECURRING"
        ? metrics.requiredThisMonth
        : Math.max(0, metrics.requiredThisMonth - contributedThisMonth);

    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      goalType: r.goalType,
      requiredThisMonth: metrics.requiredThisMonth,
      contributedThisMonth,
      stillNeeded,
      monthlyNeeded: coverage ? coverage.lines.filter((l) => !l.byDate).reduce((s, l) => s + l.stillNeeded, 0) : stillNeeded,
      status,
      progressPct: metrics.progressPct,
    };
  });

  const totalRequired = vaults.reduce((s, v) => s + v.requiredThisMonth, 0);
  const totalStillNeeded = vaults.reduce((s, v) => s + v.stillNeeded, 0);
  const mandatoryStillNeeded = vaults
    .filter((v) => v.kind === "MANDATORY")
    .reduce((s, v) => s + v.stillNeeded, 0);

  return { vaults, totalRequired, totalStillNeeded, mandatoryStillNeeded };
}
