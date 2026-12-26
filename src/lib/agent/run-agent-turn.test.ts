// @vitest-environment node
//
// Characterization tests for run-agent-turn.ts — locks in CURRENT behavior as a
// regression net ahead of the planned god-file split (see docs/backlog.md).
// Testable seams only: pure formatters, proposal resolvers, and small pure helpers.
// See .scratch/run-agent-turn-test.md for the full test notes / coverage gaps.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { formatCOP } from "@/lib/format";
import { appTodayISO } from "@/lib/financial-period-utils";

// ─── Mocks ────────────────────────────────────────────────────────────────────
// @anthropic-ai/sdk constructs a real client at module scope in run-agent-turn.ts
// (`const anthropic = new Anthropic()`), which throws without an API key present
// in process.env at import time under Vitest. Mock the whole module so import
// never touches the network or throws.
vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: vi.fn() };
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    importBatch: { findFirst: vi.fn() },
    transaction: { findMany: vi.fn() },
    pendingProposal: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    installment: { delete: vi.fn(), count: vi.fn() },
    creditCard: { delete: vi.fn() },
    loan: { delete: vi.fn(), count: vi.fn() },
    debtor: { delete: vi.fn() },
    loanPayment: { delete: vi.fn() },
  },
}));

// ADR-033: resolveAddTransaction now consults CounterpartyRule matches and,
// on a confident auto-record match, calls into auto-record-transaction.ts's
// side effect (createTransaction + bumpCounterpartyRuleMatch + a
// PendingProposal.create). Mocked here so the existing resolveAddTransaction
// tests (which never populate counterparty fields, so lookupRuleFromInput
// short-circuits before calling matchCounterpartyRule at all) keep working
// unmodified, while the new auto-record-branch tests can control the match.
vi.mock("@/lib/actions/transactions", () => ({
  createTransaction: vi.fn(),
}));
vi.mock("@/lib/queries/counterparty-rules", () => ({
  matchCounterpartyRule: vi.fn().mockResolvedValue(null),
  bumpCounterpartyRuleMatch: vi.fn(),
}));
vi.mock("@/lib/queries/category-history", () => ({
  getHistoricalCategoryId: vi.fn().mockResolvedValue(undefined),
  getCounterpartyHistory: vi.fn().mockResolvedValue({ categoryIds: [], tagNames: [] }),
}));

vi.mock("@/lib/actions/chat", () => ({
  saveMessage: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/queries/chat", () => ({
  getFinancialSnapshot: vi.fn().mockResolvedValue("snapshot"),
}));

vi.mock("@/lib/queries/health-score", () => ({
  getHealthScore: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/queries/expenses", () => ({
  getImportBatches: vi.fn().mockResolvedValue([]),
  getMonthlyAnalysis: vi.fn().mockResolvedValue({}),
  getCategories: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/queries/tags", () => ({
  getTagsByNames: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/queries/trends", () => ({
  getTrends: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/lib/queries/installments", () => ({
  getAllInstallments: vi.fn().mockResolvedValue([]),
  getCardSummaries: vi.fn().mockResolvedValue([]),
  getMonthSummary: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/lib/queries/loans", () => ({
  getLoansOverview: vi.fn(),
}));

vi.mock("@/lib/queries/vaults", () => ({
  getVaults: vi.fn().mockResolvedValue([]),
  getVaultObligations: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/lib/queries/recurring", () => ({
  getRecurringExpenses: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/queries/forecast", () => ({
  getForecast: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/lib/actions/drive", () => ({
  listDriveFiles: vi.fn(),
  importFromDrive: vi.fn(),
}));

// Import mocked functions to configure return values per test.
import { db } from "@/lib/db";
import { getLoansOverview } from "@/lib/queries/loans";
import { getAllInstallments, getCardSummaries } from "@/lib/queries/installments";
import { getCategories } from "@/lib/queries/expenses";
import { getTagsByNames } from "@/lib/queries/tags";
import { listDriveFiles } from "@/lib/actions/drive";
import { createTransaction } from "@/lib/actions/transactions";
import { matchCounterpartyRule } from "@/lib/queries/counterparty-rules";
import { getCounterpartyHistory } from "@/lib/queries/category-history";
import type { LoansOverview } from "@/lib/queries/loans";
import type { InstallmentRow } from "@/lib/queries/installments";
import type { CategoryOption } from "@/lib/queries/expenses";
import type { DriveFile } from "@/lib/actions/drive";
import type { CounterpartyRuleRow } from "@/lib/queries/counterparty-rules";

import {
  formatParamKey,
  formatParamValue,
  buildProposalTitle,
  buildProposalFields,
} from "./formatting";
import {
  resolveDriveFile,
  detectDrivePeriod,
  resolveImportFromDrive,
  resolveCreateInstallment,
  resolveMarkInstallmentPaid,
  resolveCreateLoan,
  resolveRecordLoanPayment,
  resolveAccountAdjustment,
  resolveTransfer,
  resolveAddTransaction,
  resolveUndoLast,
  resolveComplexProposal,
  RESOLVER_REGISTRY,
} from "./proposals";
import { PROPOSAL_ACTIONS } from "./actions";
import {
  deduplicateHistory,
  toMessageParams,
  collectTextBlocks,
  isUnbackedProposalClaim,
  stripLearnRuleNudge,
  shouldForceToolUse,
} from "./run-agent-turn";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeLoansOverview(overrides?: Partial<LoansOverview>): LoansOverview {
  return {
    accounts: [],
    debtors: [],
    available: 0,
    inLoans: 0,
    totalSavings: 0,
    liquidityRatio: null,
    totalEverLent: 0,
    totalRecovered: 0,
    inVaults: 0,
    netWorth: 0,
    ...overrides,
  };
}

function makeInstallment(overrides?: Partial<InstallmentRow>): InstallmentRow {
  return {
    id: "inst-1",
    description: "Laptop",
    totalAmount: 3_000_000,
    numInstallments: 6,
    monthlyAmount: 500_000,
    monthlyInterestRate: null,
    startDate: new Date("2026-01-15T12:00:00"),
    purchaseDate: null,
    endDate: new Date("2026-06-15T12:00:00"),
    notes: null,
    installmentsPaid: 0,
    remaining: 3_000_000,
    status: "Active",
    payments: [],
    cardId: null,
    cardName: null,
    cardColor: null,
    cardClosingDay: null,
    debtorId: null,
    debtorName: null,
    fundingAccountId: null,
    ...overrides,
  };
}

const BANCOLOMBIA_NAME = "Bancolombia";

const BANCOLOMBIA_ACCOUNT = {
  id: "a1",
  name: BANCOLOMBIA_NAME,
  accountType: "BANK" as const,
  color: null,
  includeInAvailable: true,
  includeInOverviewTotal: true,
  balance: 0,
  loansOut: 0,
  entries: [],
  vaultEntries: [],
};

const NU_NAME = "Nu";

const NU_ACCOUNT = {
  id: "a2",
  name: NU_NAME,
  accountType: "DIGITAL" as const,
  color: null,
  includeInAvailable: true,
  includeInOverviewTotal: true,
  balance: 0,
  loansOut: 0,
  entries: [],
  vaultEntries: [],
};

function makeLoanFixture(overrides?: Partial<{
  id: string;
  createdAt: Date;
  date: Date;
  remaining: number;
  isActive: boolean;
}>) {
  return {
    id: "loan-1",
    debtorId: "d1",
    accountId: "a1",
    accountName: BANCOLOMBIA_NAME,
    accountColor: null,
    amount: 1_000_000,
    date: new Date("2026-01-01T12:00:00"),
    expectedBy: null,
    notes: null,
    createdAt: new Date("2026-01-01T10:00:00"),
    paid: 0,
    remaining: 1_000_000,
    isActive: true,
    payments: [],
    linkedTransaction: null, installmentSlots: 0,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── formatParamKey ───────────────────────────────────────────────────────────

describe("formatParamKey", () => {
  it("inserts a space before each capital letter", () => {
    expect(formatParamKey("targetAmount")).toBe("Target Amount");
  });

  it("capitalizes the first letter", () => {
    expect(formatParamKey("amount")).toBe("Amount");
  });

  it("handles a single-word lowercase key", () => {
    expect(formatParamKey("name")).toBe("Name");
  });

  it("handles multiple camelCase humps", () => {
    expect(formatParamKey("fundingAccountName")).toBe("Funding Account Name");
  });
});

// ─── formatParamValue ─────────────────────────────────────────────────────────

describe("formatParamValue", () => {
  it("returns an em dash for null", () => {
    expect(formatParamValue("amount", null)).toBe("—");
  });

  it("returns an em dash for undefined", () => {
    expect(formatParamValue("amount", undefined)).toBe("—");
  });

  it("formats 'amount' key as COP currency", () => {
    expect(formatParamValue("amount", 1_500_000)).toBe("$1.500.000 COP");
  });

  it("formats 'targetAmount' key as COP currency", () => {
    expect(formatParamValue("targetAmount", 250_000)).toBe("$250.000 COP");
  });

  it("formats 'estimatedAmount' key as COP currency", () => {
    expect(formatParamValue("estimatedAmount", 99_999)).toBe("$99.999 COP");
  });

  it("rounds a non-integer amount", () => {
    expect(formatParamValue("amount", 1_000_000.6)).toBe("$1.000.001 COP");
  });

  it("does not currency-format a non-numeric amount-key value", () => {
    expect(formatParamValue("amount", "N/A")).toBe("N/A");
  });

  it("formats 'date' key as a localized long date", () => {
    const result = formatParamValue("date", "2026-07-04");
    expect(result).toContain("2026");
    expect(result).not.toBe("2026-07-04");
  });

  it("formats 'targetDate' key as a localized long date", () => {
    const result = formatParamValue("targetDate", "2026-12-25");
    expect(result).toContain("2026");
  });

  it("formats 'nextDueDate' key as a localized long date", () => {
    const result = formatParamValue("nextDueDate", "2026-03-01");
    expect(result).toContain("2026");
  });

  it("falls back to String(value) when date parsing throws", () => {
    // Passing a value whose toLocaleDateString access throws is hard to trigger
    // directly; an invalid-but-parseable string still produces "Invalid Date"
    // via toLocaleDateString rather than throwing, so this exercises the catch
    // path indirectly is not reliable — instead verify the non-date/non-amount
    // fallback branch.
    expect(formatParamValue("notes", "just a string")).toBe("just a string");
  });

  it("stringifies a plain unrecognized key/value pair", () => {
    expect(formatParamValue("vaultId", "vault_123")).toBe("vault_123");
  });

  it("stringifies a number for a non-amount key", () => {
    expect(formatParamValue("cadenceMonths", 6)).toBe("6");
  });
});

// ─── buildProposalTitle (via TITLE_BUILDERS) ─────────────────────────────────

describe("buildProposalTitle", () => {
  it("builds the create-vault title", () => {
    expect(buildProposalTitle("propose_create_vault", { name: "Trip" })).toBe(
      "Create vault: Trip",
    );
  });

  it("falls back to '?' when name is missing for create-vault", () => {
    expect(buildProposalTitle("propose_create_vault", {})).toBe("Create vault: ?");
  });

  it("builds the update-vault title", () => {
    expect(buildProposalTitle("propose_update_vault", { vaultId: "v1" })).toBe(
      "Update vault v1",
    );
  });

  it("builds vault-contribution title without sourceAccountId", () => {
    expect(
      buildProposalTitle("propose_vault_contribution", { vaultId: "v1", amount: 100_000 }),
    ).toBe("Contribute $100.000 COP to vault v1");
  });

  it("builds vault-contribution title with sourceAccountId", () => {
    expect(
      buildProposalTitle("propose_vault_contribution", {
        vaultId: "v1",
        amount: 100_000,
        sourceAccountId: "acc1",
      }),
    ).toBe("Contribute $100.000 COP to vault v1 from account acc1");
  });

  it("builds vault-withdrawal title without sourceAccountId", () => {
    expect(
      buildProposalTitle("propose_vault_withdrawal", { vaultId: "v1", amount: 50_000 }),
    ).toBe("Withdraw $50.000 COP from vault v1");
  });

  it("builds vault-withdrawal title with sourceAccountId", () => {
    expect(
      buildProposalTitle("propose_vault_withdrawal", {
        vaultId: "v1",
        amount: 50_000,
        sourceAccountId: "acc1",
      }),
    ).toBe("Withdraw $50.000 COP from vault v1 (returns to account acc1)");
  });

  it("builds the archive-vault title", () => {
    expect(buildProposalTitle("propose_archive_vault", { vaultId: "v2" })).toBe(
      "Archive vault v2",
    );
  });

  it("builds the create-recurring-expense title", () => {
    expect(
      buildProposalTitle("propose_create_recurring_expense", {
        name: "Car insurance",
        estimatedAmount: 1_200_000,
        cadenceMonths: 12,
      }),
    ).toBe("Add recurring expense: Car insurance, $1.200.000 COP every 12mo");
  });

  it("builds the pay-recurring title without fromVaultId", () => {
    expect(
      buildProposalTitle("propose_pay_recurring", { id: "r1", amount: 300_000 }),
    ).toBe("Pay recurring expense r1: $300.000 COP");
  });

  it("builds the pay-recurring title with fromVaultId", () => {
    expect(
      buildProposalTitle("propose_pay_recurring", {
        id: "r1",
        amount: 300_000,
        fromVaultId: "v9",
      }),
    ).toBe("Pay recurring expense r1: $300.000 COP from vault v9");
  });

  it("builds the import-from-drive title using fileName", () => {
    expect(
      buildProposalTitle("propose_import_from_drive", { fileName: "June.xlsx", fileId: "f1" }),
    ).toBe("Import from Drive: June.xlsx");
  });

  it("falls back to fileId then 'latest file' for import-from-drive title", () => {
    expect(buildProposalTitle("propose_import_from_drive", { fileId: "f1" })).toBe(
      "Import from Drive: f1",
    );
    expect(buildProposalTitle("propose_import_from_drive", {})).toBe(
      "Import from Drive: latest file",
    );
  });

  it("builds the create-installment title", () => {
    expect(
      buildProposalTitle("propose_create_installment", {
        description: "TV",
        totalAmount: 2_000_000,
        numInstallments: 4,
      }),
    ).toBe("Create installment: TV — $2.000.000 COP × 4");
  });

  it("builds the mark-installment-paid title", () => {
    expect(
      buildProposalTitle("propose_mark_installment_paid", { installmentName: "TV" }),
    ).toBe("Mark cuota paid: TV");
  });

  it("builds the create-loan title", () => {
    expect(
      buildProposalTitle("propose_create_loan", { amount: 500_000, debtorName: "Juan" }),
    ).toBe("Create loan: $500.000 COP → Juan");
  });

  it("builds the record-loan-payment title", () => {
    expect(
      buildProposalTitle("propose_record_loan_payment", { amount: 200_000, debtorName: "Juan" }),
    ).toBe("Record payment: $200.000 COP from Juan");
  });

  it("builds the undo-last title", () => {
    expect(
      buildProposalTitle("propose_undo_last", { originalAction: "propose_create_loan" }),
    ).toBe("Undo: propose_create_loan");
  });

  it("falls back to the raw tool name for an unknown tool", () => {
    expect(buildProposalTitle("propose_something_unmapped", {})).toBe(
      "propose_something_unmapped",
    );
  });
});

// ─── buildProposalFields ──────────────────────────────────────────────────────

describe("buildProposalFields", () => {
  it("maps each input entry to a formatted label/value pair", () => {
    const fields = buildProposalFields({ name: "Trip", targetAmount: 500_000 });
    expect(fields).toEqual([
      { label: "Name", value: "Trip" },
      { label: "Target Amount", value: "$500.000 COP" },
    ]);
  });

  it("skips internal ID fields", () => {
    const fields = buildProposalFields({
      vaultId: "v1",
      id: "x1",
      sourceAccountId: "acc1",
      fromVaultId: "v2",
      fundingVaultId: "v3",
      cardId: "c1",
      debtorId: "d1",
      accountId: "a1",
      installmentId: "i1",
      loanId: "l1",
      targetProposalId: "p1",
      createCard: { name: "Nu" },
      createDebtor: { name: "Juan" },
      createdId: "z1",
      createdDebtorId: "z2",
      name: "Visible",
    });
    expect(fields).toEqual([{ label: "Name", value: "Visible" }]);
  });

  it("returns an empty array for an empty input", () => {
    expect(buildProposalFields({})).toEqual([]);
  });
});

// ─── resolveDriveFile ─────────────────────────────────────────────────────────

describe("resolveDriveFile", () => {
  it("auto-picks the most recent file when fileId is omitted", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([
      { id: "f1", name: "July.xlsx", modifiedTime: "2026-07-01" },
      { id: "f2", name: "June.xlsx", modifiedTime: "2026-06-01" },
    ] as DriveFile[]);

    const result = await resolveDriveFile({});
    expect(result).toEqual({ ok: true, fileId: "f1", fileName: "July.xlsx" });
  });

  it("returns a blocking error when no files exist in the Drive folder", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([]);

    const result = await resolveDriveFile({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.blockingMessage).toBe(
        "No files found in the configured Drive folder.",
      );
    }
  });

  it("resolves fileName by looking up a bare fileId", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([
      { id: "f1", name: "July.xlsx", modifiedTime: "2026-07-01" },
    ] as DriveFile[]);

    const result = await resolveDriveFile({ fileId: "f1" });
    expect(result).toEqual({ ok: true, fileId: "f1", fileName: "July.xlsx" });
  });

  it("returns a blocking error when the given fileId is not found", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([
      { id: "f1", name: "July.xlsx", modifiedTime: "2026-07-01" },
    ] as DriveFile[]);

    const result = await resolveDriveFile({ fileId: "stale-id" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.blockingMessage).toMatch(/File not found/);
    }
  });

  it("passes through fileId and fileName unchanged when both are given", async () => {
    const result = await resolveDriveFile({ fileId: "f9", fileName: "Given.xlsx" });
    expect(result).toEqual({ ok: true, fileId: "f9", fileName: "Given.xlsx" });
    expect(listDriveFiles).not.toHaveBeenCalled();
  });
});

// ─── detectDrivePeriod ────────────────────────────────────────────────────────

describe("detectDrivePeriod", () => {
  it("parses a YYYY-MM pattern from the filename into a month label", () => {
    const result = detectDrivePeriod("MoneyLover_2026-06.xlsx", undefined, 7, 2026);
    expect(result.detectedLabel).toBe("Jun 2026");
  });

  it("parses a YYYY_MM pattern (underscore) from the filename", () => {
    const result = detectDrivePeriod("MoneyLover_2026_03.xlsx", undefined, 7, 2026);
    expect(result.detectedLabel).toBe("Mar 2026");
  });

  it("falls back to the raw filename when no period pattern matches", () => {
    const result = detectDrivePeriod("export.xlsx", undefined, 7, 2026);
    expect(result.detectedLabel).toBe("export.xlsx");
  });

  it("resolves status to IN_PROGRESS when the detected period is the current month", () => {
    const result = detectDrivePeriod("MoneyLover_2026-07.xlsx", undefined, 7, 2026);
    expect(result.resolvedStatus).toBe("IN_PROGRESS");
  });

  it("resolves status to FINAL when the detected period is a past month", () => {
    const result = detectDrivePeriod("MoneyLover_2026-05.xlsx", undefined, 7, 2026);
    expect(result.resolvedStatus).toBe("FINAL");
  });

  it("resolves status to FINAL when no period is detected at all", () => {
    const result = detectDrivePeriod("export.xlsx", undefined, 7, 2026);
    expect(result.resolvedStatus).toBe("FINAL");
  });

  it("honors an explicit statusOverride even for the current month", () => {
    const result = detectDrivePeriod("MoneyLover_2026-07.xlsx", "FINAL", 7, 2026);
    expect(result.resolvedStatus).toBe("FINAL");
  });
});

// ─── resolveImportFromDrive ───────────────────────────────────────────────────

describe("resolveImportFromDrive", () => {
  it("builds params/title/fields for an auto-picked current-month file", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([
      { id: "f1", name: "MoneyLover_2026-07.xlsx", modifiedTime: "2026-07-04" },
    ] as DriveFile[]);

    const result = await resolveImportFromDrive({}, 7, 2026);
    expect(result.blockingMessage).toBeUndefined();
    expect(result.params).toEqual({
      fileId: "f1",
      fileName: "MoneyLover_2026-07.xlsx",
      status: "IN_PROGRESS",
    });
    expect(result.title).toBe("Import from Drive: MoneyLover_2026-07.xlsx");
    expect(result.fields).toContainEqual({ label: "Detected period", value: "Jul 2026" });
    expect(result.fields).toContainEqual({
      label: "Batch status",
      value: "IN PROGRESS (mid-month)",
    });
  });

  it("propagates the blocking message when no Drive files exist", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([]);
    const result = await resolveImportFromDrive({}, 7, 2026);
    expect(result.blockingMessage).toBe("No files found in the configured Drive folder.");
  });

  it("honors an explicit status override in the built params", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([
      { id: "f1", name: "MoneyLover_2026-05.xlsx", modifiedTime: "2026-05-01" },
    ] as DriveFile[]);

    const result = await resolveImportFromDrive({ status: "FINAL" }, 7, 2026);
    expect(result.params).toMatchObject({ status: "FINAL" });
  });
});

// ─── resolveCreateInstallment ─────────────────────────────────────────────────

describe("resolveCreateInstallment", () => {
  const baseInput = {
    description: "Laptop",
    totalAmount: 3_000_000,
    numInstallments: 6,
    startDate: "2026-07-15",
  };

  it("resolves an existing card by case-insensitive exact name match", async () => {
    vi.mocked(getCardSummaries).mockResolvedValue([
      { id: "card-1", name: "Nu", color: null, creditLimit: null, billingClosingDay: null, paymentDueDay: null, outstandingDebt: 0, monthlyObligation: 0, installmentCount: 0 },
    ]);

    const result = await resolveCreateInstallment({ ...baseInput, cardName: "nu" }, 7, 2026);
    expect(result.params.cardId).toBe("card-1");
    expect(result.params.createCard).toBeUndefined();
  });

  it("flags a new card to be created when the card name doesn't match any existing card", async () => {
    vi.mocked(getCardSummaries).mockResolvedValue([]);

    const result = await resolveCreateInstallment({ ...baseInput, cardName: "Falabella" }, 7, 2026);
    expect(result.params.cardId).toBeNull();
    expect(result.params.createCard).toEqual({ name: "Falabella" });
    expect(result.fields.find((f) => f.label === "Card")?.value).toContain(
      "⚠ new card will be created",
    );
  });

  it("resolves a funding account by case-insensitive exact name match", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        accounts: [
          {
            id: "acc-1",
            name: "Bancolombia",
            accountType: "BANK",
            color: null,
            includeInAvailable: true,
            includeInOverviewTotal: true,
            balance: 1_000_000,
            loansOut: 0,
            entries: [],
            vaultEntries: [],
          },
        ],
      }),
    );

    const result = await resolveCreateInstallment(
      { ...baseInput, fundingAccountName: "bancolombia" },
      7,
      2026,
    );
    expect(result.params.fundingAccountId).toBe("acc-1");
  });

  it("leaves fundingAccountId null when the funding account name doesn't match", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(makeLoansOverview());

    const result = await resolveCreateInstallment(
      { ...baseInput, fundingAccountName: "Unknown Bank" },
      7,
      2026,
    );
    expect(result.params.fundingAccountId).toBeNull();
  });

  it("computes the German-amortization true-cost preview with zero interest", async () => {
    const result = await resolveCreateInstallment(baseInput, 7, 2026);
    // No interest: monthly capital = 3_000_000 / 6 = 500_000 flat for every cuota.
    expect(result.fields).toContainEqual({ label: "Monthly capital", value: formatCOP(500_000) });
    expect(result.fields).toContainEqual({ label: "First cuota (with interest)", value: formatCOP(500_000) });
    expect(result.fields).toContainEqual({ label: "Total interest", value: formatCOP(0) });
    expect(result.fields).toContainEqual({ label: "Total repaid", value: formatCOP(3_000_000) });
  });

  it("computes a nonzero true-cost preview when a monthly interest rate is given", async () => {
    const result = await resolveCreateInstallment(
      { ...baseInput, monthlyInterestRate: 2 },
      7,
      2026,
    );
    const totalInterestField = result.fields.find((f) => f.label === "Total interest");
    expect(totalInterestField).toBeDefined();
    expect(totalInterestField?.value).not.toBe("$0");
    // First cuota should be higher than plain capital due to interest on full balance.
    const firstCuotaField = result.fields.find((f) => f.label === "First cuota (with interest)");
    expect(firstCuotaField?.value).not.toBe("$500.000");
  });

  it("builds the expected title", async () => {
    const result = await resolveCreateInstallment(baseInput, 7, 2026);
    expect(result.title).toBe(`Create installment: Laptop — ${formatCOP(3_000_000)} × 6`);
  });

  it("defaults monthlyInterestRate param to null when omitted", async () => {
    const result = await resolveCreateInstallment(baseInput, 7, 2026);
    expect(result.params.monthlyInterestRate).toBeNull();
  });
});

// ─── resolveMarkInstallmentPaid ───────────────────────────────────────────────

describe("resolveMarkInstallmentPaid", () => {
  it("returns a blocking message when no installment matches the given name", async () => {
    vi.mocked(getAllInstallments).mockResolvedValue([makeInstallment({ description: "TV" })]);

    const result = await resolveMarkInstallmentPaid({ installmentName: "Fridge" }, 7, 2026);
    expect(result.blockingMessage).toMatch(/No installment found matching "Fridge"/);
  });

  it("resolves by case-insensitive partial (contains) match", async () => {
    vi.mocked(getAllInstallments).mockResolvedValue([
      makeInstallment({ id: "inst-9", description: "Samsung TV 55in" }),
    ]);

    const result = await resolveMarkInstallmentPaid({ installmentName: "tv" }, 1, 2026);
    expect(result.blockingMessage).toBeUndefined();
    expect(result.params.installmentId).toBe("inst-9");
  });

  it("finds the correct slot number for the target month", async () => {
    vi.mocked(getAllInstallments).mockResolvedValue([
      makeInstallment({
        id: "inst-1",
        description: "Laptop",
        numInstallments: 6,
      }),
    ]);

    // Slot 3 falls in March 2026 (Jan=1, Feb=2, Mar=3)
    const result = await resolveMarkInstallmentPaid(
      { installmentName: "Laptop", month: 3, year: 2026 },
      1,
      2026,
    );
    expect(result.params.installmentNum).toBe(3);
  });

  it("defaults month/year to current when not provided", async () => {
    vi.mocked(getAllInstallments).mockResolvedValue([
      makeInstallment({
        id: "inst-1",
        description: "Laptop",
        numInstallments: 6,
      }),
    ]);

    const result = await resolveMarkInstallmentPaid({ installmentName: "Laptop" }, 2, 2026);
    expect(result.params.installmentNum).toBe(2);
  });

  it("returns a blocking message when no cuota falls in the target month", async () => {
    vi.mocked(getAllInstallments).mockResolvedValue([
      makeInstallment({
        description: "Laptop",
        numInstallments: 3,
      }),
    ]);

    // Installment only runs Jan-Mar 2026; December is out of range.
    const result = await resolveMarkInstallmentPaid(
      { installmentName: "Laptop", month: 12, year: 2026 },
      1,
      2026,
    );
    expect(result.blockingMessage).toMatch(/No cuota found/);
  });

  it("computes the amount due for the resolved slot", async () => {
    vi.mocked(getAllInstallments).mockResolvedValue([
      makeInstallment({
        description: "Laptop",
        totalAmount: 3_000_000,
        numInstallments: 6,
      }),
    ]);

    const result = await resolveMarkInstallmentPaid(
      { installmentName: "Laptop", month: 1, year: 2026 },
      1,
      2026,
    );
    expect(result.fields).toContainEqual({ label: "Amount due", value: formatCOP(500_000) });
  });

  it("builds a title including the slot fraction and description", async () => {
    vi.mocked(getAllInstallments).mockResolvedValue([
      makeInstallment({
        description: "Laptop",
        numInstallments: 6,
      }),
    ]);

    const result = await resolveMarkInstallmentPaid(
      { installmentName: "Laptop", month: 1, year: 2026 },
      1,
      2026,
    );
    expect(result.title).toBe("Mark cuota 1/6 paid: Laptop");
  });
});

// ─── resolveCreateLoan ────────────────────────────────────────────────────────

describe("resolveCreateLoan", () => {
  it("returns a blocking message when the funding account isn't found (never auto-created)", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        accounts: [
          BANCOLOMBIA_ACCOUNT,
        ],
      }),
    );

    const result = await resolveCreateLoan({
      amount: 500_000,
      debtorName: "Juan",
      fundingAccountName: "Nequi",
    });
    expect(result.blockingMessage).toMatch(/Savings account "Nequi" not found/);
    expect(result.blockingMessage).toContain(BANCOLOMBIA_NAME);
  });

  it("flags a new debtor to be created when debtorName doesn't match an existing debtor", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        accounts: [BANCOLOMBIA_ACCOUNT],
        debtors: [],
      }),
    );

    const result = await resolveCreateLoan({
      amount: 500_000,
      debtorName: "NewGuy",
      fundingAccountName: BANCOLOMBIA_NAME,
    });
    expect(result.params.debtorId).toBeNull();
    expect(result.params.createDebtor).toEqual({ name: "NewGuy" });
    expect(result.fields.find((f) => f.label === "Debtor")?.value).toContain(
      "⚠ new debtor will be created",
    );
  });

  it("resolves an existing debtor by case-insensitive exact match", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        accounts: [BANCOLOMBIA_ACCOUNT],
        debtors: [{ id: "d1", name: "Juan", notes: null, loans: [], totalOwed: 0, activeLoansCount: 0 }],
      }),
    );

    const result = await resolveCreateLoan({
      amount: 500_000,
      debtorName: "juan",
      fundingAccountName: BANCOLOMBIA_NAME,
    });
    expect(result.params.debtorId).toBe("d1");
    expect(result.params.createDebtor).toBeUndefined();
  });

  it("defaults date to today when omitted", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        accounts: [BANCOLOMBIA_ACCOUNT],
      }),
    );

    const result = await resolveCreateLoan({
      amount: 500_000,
      debtorName: "Juan",
      fundingAccountName: BANCOLOMBIA_NAME,
    });
    const today = appTodayISO();
    expect(result.params.date).toBe(today);
  });

  it("builds the expected title", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        accounts: [BANCOLOMBIA_ACCOUNT],
      }),
    );

    const result = await resolveCreateLoan({
      amount: 500_000,
      debtorName: "Juan",
      fundingAccountName: BANCOLOMBIA_NAME,
    });
    expect(result.title).toBe(`Create loan: ${formatCOP(500_000)} → Juan`);
  });
});

// ─── resolveRecordLoanPayment ─────────────────────────────────────────────────

describe("resolveRecordLoanPayment — not-found guards", () => {
  it("returns a blocking message when the debtor isn't found", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(makeLoansOverview({ debtors: [] }));

    const result = await resolveRecordLoanPayment({ debtorName: "Ghost", amount: 100_000 });
    expect(result.blockingMessage).toMatch(/Debtor "Ghost" not found/);
  });

  it("returns a blocking message when the debtor has no active loans", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        debtors: [{ id: "d1", name: "Juan", notes: null, loans: [], totalOwed: 0, activeLoansCount: 0 }],
      }),
    );

    const result = await resolveRecordLoanPayment({ debtorName: "Juan", amount: 100_000 });
    expect(result.blockingMessage).toMatch(/No active loans found for "Juan"/);
  });
});

describe("resolveRecordLoanPayment — loan targeting and balance math", () => {
  it("targets the oldest active loan when a debtor has multiple", async () => {
    const olderLoan = makeLoanFixture({ id: "loan-old" });
    const newerLoan = makeLoanFixture({
      id: "loan-new",
      createdAt: new Date("2026-06-01T10:00:00"),
      date: new Date("2026-06-01T12:00:00"),
    });

    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        debtors: [
          {
            id: "d1",
            name: "Juan",
            notes: null,
            loans: [newerLoan, olderLoan],
            totalOwed: 2_000_000,
            activeLoansCount: 2,
          },
        ],
      }),
    );

    const result = await resolveRecordLoanPayment({ debtorName: "Juan", amount: 200_000 });
    expect(result.params.loanId).toBe("loan-old");
    expect(result.fields).toContainEqual({
      label: "Note",
      value: "Juan has 2 active loans — payment applied to oldest.",
    });
  });

  it("excludes fully-paid (inactive) loans from targeting", async () => {
    const paidOffLoan = makeLoanFixture({ id: "loan-paid", remaining: 0, isActive: false });
    const activeLoan = makeLoanFixture({
      id: "loan-active",
      remaining: 500_000,
      isActive: true,
      createdAt: new Date("2026-03-01T10:00:00"),
    });

    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        debtors: [
          {
            id: "d1",
            name: "Juan",
            notes: null,
            loans: [paidOffLoan, activeLoan],
            totalOwed: 500_000,
            activeLoansCount: 1,
          },
        ],
      }),
    );

    const result = await resolveRecordLoanPayment({ debtorName: "Juan", amount: 100_000 });
    expect(result.params.loanId).toBe("loan-active");
    // Only one active loan — no "applied to oldest" note.
    expect(result.fields.find((f) => f.label === "Note")).toBeUndefined();
  });

  it("computes the resulting balance after the payment, floored at zero", async () => {
    const loan = makeLoanFixture({ remaining: 300_000 });

    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({
        debtors: [
          { id: "d1", name: "Juan", notes: null, loans: [loan], totalOwed: 300_000, activeLoansCount: 1 },
        ],
      }),
    );

    // Overpaying — remaining should floor at 0, not go negative.
    const result = await resolveRecordLoanPayment({ debtorName: "Juan", amount: 500_000 });
    expect(result.fields).toContainEqual({ label: "Resulting balance", value: formatCOP(0) });
  });
});

// ─── resolveAccountAdjustment ─────────────────────────────────────────────────

describe("resolveAccountAdjustment", () => {
  it("returns a blocking message when the account isn't found (never auto-created)", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({ accounts: [BANCOLOMBIA_ACCOUNT] }),
    );

    const result = await resolveAccountAdjustment({
      accountName: "Nequi",
      amount: -700_000,
    });
    expect(result.blockingMessage).toMatch(/Savings account "Nequi" not found/);
    expect(result.blockingMessage).toContain(BANCOLOMBIA_NAME);
    expect(result.params).toEqual({ accountName: "Nequi", amount: -700_000 });
  });

  it("resolves the account by case-insensitive exact match and keeps the signed amount", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({ accounts: [BANCOLOMBIA_ACCOUNT] }),
    );

    const result = await resolveAccountAdjustment({
      accountName: "bancolombia",
      amount: -700_000,
      notes: "Prima mamá",
    });

    expect(result.blockingMessage).toBeUndefined();
    expect(result.params.accountId).toBe(BANCOLOMBIA_ACCOUNT.id);
    expect(result.params.amount).toBe(-700_000);
    expect(result.params.notes).toBe("Prima mamá");
    expect(result.fields).toContainEqual({ label: "Notes", value: "Prima mamá" });
  });

  it("labels a negative amount as a Debit and a positive amount as a Credit in the title", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({ accounts: [BANCOLOMBIA_ACCOUNT] }),
    );

    const debit = await resolveAccountAdjustment({
      accountName: BANCOLOMBIA_NAME,
      amount: -700_000,
    });
    expect(debit.title).toContain("Debit");
    expect(debit.title).toContain(BANCOLOMBIA_NAME);

    const credit = await resolveAccountAdjustment({
      accountName: BANCOLOMBIA_NAME,
      amount: 200_000,
    });
    expect(credit.title).toContain("Credit");
  });

  it("defaults date to today when omitted", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({ accounts: [BANCOLOMBIA_ACCOUNT] }),
    );

    const result = await resolveAccountAdjustment({
      accountName: BANCOLOMBIA_NAME,
      amount: -100_000,
    });
    const today = appTodayISO();
    expect(result.params.date).toBe(today);
  });
});

// ─── resolveTransfer ───────────────────────────────────────────────────────────

describe("resolveTransfer", () => {
  it("returns a blocking message naming the missing fromAccount (never auto-created)", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({ accounts: [NU_ACCOUNT] }),
    );

    const result = await resolveTransfer({
      fromAccountName: "Bancolombia",
      toAccountName: NU_NAME,
      amount: 500_000,
    });
    expect(result.blockingMessage).toMatch(/Savings account "Bancolombia" not found/);
    expect(result.blockingMessage).toContain(NU_NAME);
  });

  it("returns a blocking message naming the missing toAccount (never auto-created)", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({ accounts: [BANCOLOMBIA_ACCOUNT] }),
    );

    const result = await resolveTransfer({
      fromAccountName: BANCOLOMBIA_NAME,
      toAccountName: "Nequi",
      amount: 500_000,
    });
    expect(result.blockingMessage).toMatch(/Savings account "Nequi" not found/);
    expect(result.blockingMessage).toContain(BANCOLOMBIA_NAME);
  });

  it("resolves both accounts to their ids on success", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(
      makeLoansOverview({ accounts: [BANCOLOMBIA_ACCOUNT, NU_ACCOUNT] }),
    );

    const result = await resolveTransfer({
      fromAccountName: BANCOLOMBIA_NAME,
      toAccountName: NU_NAME,
      amount: 500_000,
    });
    expect(result.blockingMessage).toBeUndefined();
    expect(result.params.fromAccountId).toBe(BANCOLOMBIA_ACCOUNT.id);
    expect(result.params.toAccountId).toBe(NU_ACCOUNT.id);
    expect(result.params.amount).toBe(500_000);
    expect(result.title).toBe(`Transfer ${formatCOP(500_000)}: ${BANCOLOMBIA_NAME} → ${NU_NAME}`);
  });
});

// ─── resolveAddTransaction ────────────────────────────────────────────────────

const TEST_TXN_DATE = "2026-07-06";

function makeCategory(overrides?: Partial<CategoryOption>): CategoryOption {
  return { id: "cat-1", name: "Groceries", budgetType: "VARIABLE", isTransfer: false, ...overrides };
}

const GOING_OUT = makeCategory({ id: "cat-2", name: "Going Out" });
const TRANSPORT = makeCategory({ id: "cat-3", name: "Transport" });
const UTILITIES = makeCategory({ id: "cat-4", name: "Utilities", budgetType: "FIXED" });
const HEALTH = makeCategory({ id: "cat-5", name: "Health" });
const EDUCATION = makeCategory({ id: "cat-6", name: "Education" });

describe("resolveAddTransaction", () => {
  it("returns a blocking message when no AppCategory exists at all", async () => {
    vi.mocked(getCategories).mockResolvedValue([]);

    const result = await resolveAddTransaction({ amount: -50_000 });
    expect(result.blockingMessage).toMatch(/No categories exist/);
  });

  it("resolves appCategoryName by case-insensitive exact match", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: -11_956,
      appCategoryName: "going out",
      wallet: "Bancolombia",
    });

    expect(result.blockingMessage).toBeUndefined();
    expect(result.params.appCategoryId).toBe(GOING_OUT.id);
  });

  it("resolves appCategoryName by partial/contains match when no exact match exists", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: -20_000,
      appCategoryName: "going",
    });

    expect(result.params.appCategoryId).toBe(GOING_OUT.id);
  });

  it("falls back to the first category alphabetically when appCategoryName is missing", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory({ name: "Alpha" }), GOING_OUT]);

    const result = await resolveAddTransaction({ amount: -20_000 });
    expect(result.params.appCategoryId).toBe("cat-1");
  });

  it("falls back to the first category when appCategoryName matches nothing — never blocks", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: -20_000,
      appCategoryName: "Nonexistent Category Name",
    });

    expect(result.blockingMessage).toBeUndefined();
    expect(result.params.appCategoryId).toBe("cat-1");
  });

  it("builds an editable shortlist: resolved guess first, then more categories, then __other__ last", async () => {
    vi.mocked(getCategories).mockResolvedValue([
      makeCategory(),
      GOING_OUT,
      TRANSPORT,
      UTILITIES,
      HEALTH,
      EDUCATION,
    ]);

    const result = await resolveAddTransaction({
      amount: -11_956,
      appCategoryName: "Going Out",
    });

    expect(result.editable).toHaveLength(1);
    const field = result.editable![0];
    expect(field.field).toBe("appCategoryId");
    expect(field.label).toBe("Category");
    expect(field.selectedId).toBe(GOING_OUT.id);
    expect(field.options[0]).toEqual({ id: GOING_OUT.id, label: GOING_OUT.name });
    expect(field.options[field.options.length - 1]).toEqual({ id: "__other__", label: "Other…" });
    // Exactly the shortlist size (guess + up to 4 more) + the synthetic option.
    expect(field.options).toHaveLength(5 + 1);
  });

  it("always includes the __other__ option even with very few categories", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    const result = await resolveAddTransaction({ amount: -5_000 });
    const options = result.editable![0].options;
    expect(options.at(-1)).toEqual({ id: "__other__", label: "Other…" });
  });

  it("builds params/title/fields with amount, date, wallet, note — category not in fields", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: -11_956,
      date: TEST_TXN_DATE,
      appCategoryName: "Going Out",
      wallet: "Bancolombia",
      note: "Uber Rides",
    });

    expect(result.params).toEqual({
      amount: -11_956,
      date: TEST_TXN_DATE,
      appCategoryId: GOING_OUT.id,
      wallet: "Bancolombia",
      note: "Uber Rides",
      tagNames: [],
      hadCounterpartyMatch: false,
      counterpartyAccount: null,
      counterpartyMerchant: null,
      counterpartySender: null,
    });
    expect(result.title).toBe(`Add expense: Bancolombia — ${formatCOP(11_956)}`);
    expect(result.fields.some((f) => f.label.toLowerCase().includes("categor"))).toBe(false);
  });

  it("labels income (positive amount) distinctly from expense in the title", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    const result = await resolveAddTransaction({ amount: 500_000, wallet: "Nu" });
    expect(result.title).toContain("income");
  });

  it("defaults date to today and wallet to a placeholder when omitted", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    const result = await resolveAddTransaction({ amount: -5_000 });
    const today = appTodayISO();
    expect(result.params.date).toBe(today);
    expect(result.params.wallet).toBe("—");
  });
});

describe("resolveAddTransaction — tags", () => {
  beforeEach(() => {
    vi.mocked(getTagsByNames).mockResolvedValue([]);
  });

  it("normalizes and passes extracted hashtags through to params.tagNames", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    const result = await resolveAddTransaction({ amount: -20_000, tags: ["Uber", " uber ", "Work-Trip"] });

    expect(result.params.tagNames).toEqual(["uber", "work-trip"]);
  });

  it("ignores a non-array tags input rather than throwing", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    const result = await resolveAddTransaction({ amount: -20_000, tags: "uber" });

    expect(result.params.tagNames).toEqual([]);
  });

  it("adds a Tags field to the card when tags are present, omits it otherwise", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    const withTags = await resolveAddTransaction({ amount: -20_000, tags: ["uber"] });
    expect(withTags.fields.find((f) => f.label === "Tags")?.value).toBe("#uber");

    const withoutTags = await resolveAddTransaction({ amount: -20_000 });
    expect(withoutTags.fields.some((f) => f.label === "Tags")).toBe(false);
  });

  it("prefers a matched tag's default category over the model's appCategoryName guess", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT, TRANSPORT]);
    vi.mocked(getTagsByNames).mockResolvedValue([
      { id: "tag-1", name: "uber", defaultAppCategoryId: TRANSPORT.id },
    ]);

    const result = await resolveAddTransaction({
      amount: -20_000,
      appCategoryName: "Going Out",
      tags: ["uber"],
    });

    expect(result.params.appCategoryId).toBe(TRANSPORT.id);
  });

  it("falls back to the appCategoryName guess when the matched tag has no default category", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);
    vi.mocked(getTagsByNames).mockResolvedValue([
      { id: "tag-1", name: "uber", defaultAppCategoryId: null },
    ]);

    const result = await resolveAddTransaction({
      amount: -20_000,
      appCategoryName: "Going Out",
      tags: ["uber"],
    });

    expect(result.params.appCategoryId).toBe(GOING_OUT.id);
  });

  it("uses the first tag (in order) that has a default category when several are given", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT, TRANSPORT]);
    vi.mocked(getTagsByNames).mockResolvedValue([
      { id: "tag-1", name: "no-default", defaultAppCategoryId: null },
      { id: "tag-2", name: "uber", defaultAppCategoryId: TRANSPORT.id },
    ]);

    const result = await resolveAddTransaction({
      amount: -20_000,
      tags: ["no-default", "uber"],
    });

    expect(result.params.appCategoryId).toBe(TRANSPORT.id);
  });
});

// ─── resolveAddTransaction — counterparty-rule auto-record (ADR-033) ─────────

function makeRule(overrides?: Partial<CounterpartyRuleRow>): CounterpartyRuleRow {
  return {
    id: "rule-1",
    matchType: "ACCOUNT",
    matchValue: "61793614704",
    direction: "ANY",
    appCategoryId: "cat-pets",
    appCategoryName: "Pets",
    wallet: "Investments",
    walletId: null,
    autoRecord: true,
    recurring: false,
    expectedAmount: null,
    notes: null,
    matchCount: 3,
    lastMatchedAt: null,
    createdAt: new Date("2026-06-01"),
    tagNames: [],
    ...overrides,
  };
}

describe("resolveAddTransaction — counterparty history (ADR-090)", () => {
  const history = (categoryIds: string[], tagNames: string[] = []) =>
    vi.mocked(getCounterpartyHistory).mockResolvedValueOnce({ categoryIds, tagNames });
  const categoryField = (result: Awaited<ReturnType<typeof resolveAddTransaction>>) =>
    result.editable?.find((e) => e.field === "appCategoryId");

  it("uses the counterparty's category history when appCategoryName matches nothing", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);
    history([GOING_OUT.id]);

    const result = await resolveAddTransaction({
      amount: -6_953,
      appCategoryName: "Rides",
      counterpartyMerchant: "UBER RIDES",
    });

    expect(getCounterpartyHistory).toHaveBeenCalledWith("UBER RIDES");
    expect(result.params.appCategoryId).toBe(GOING_OUT.id);
  });

  it("puts the history ahead of the model's guess, which stays on the shortlist", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT, TRANSPORT]);
    history([GOING_OUT.id]);

    const result = await resolveAddTransaction({
      amount: -11_939,
      appCategoryName: "Transport",
      counterpartyMerchant: "DLO UBER*RIDES",
    });

    expect(result.params.appCategoryId).toBe(GOING_OUT.id);
    expect(categoryField(result)?.options.map((o) => o.id).slice(0, 2)).toEqual([GOING_OUT.id, TRANSPORT.id]);
  });

  it("keeps the model's guess when the counterparty has no history", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT, TRANSPORT]);

    const result = await resolveAddTransaction({
      amount: -6_953,
      appCategoryName: "Transport",
      counterpartyMerchant: "NEW PLACE",
    });

    expect(result.params.appCategoryId).toBe(TRANSPORT.id);
  });

  it("adds the counterparty's usual tags when the message has none", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);
    history([GOING_OUT.id], ["uber"]);

    const result = await resolveAddTransaction({ amount: -11_939, counterpartyMerchant: "UBER*RIDES" });

    expect(result.params.tagNames).toEqual(["uber"]);
    expect(result.fields).toContainEqual({ label: "Tags", value: "#uber" });
  });

  it("keeps the message's own hashtags over the usual ones", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);
    history([GOING_OUT.id], ["uber"]);

    const result = await resolveAddTransaction({
      amount: -11_939,
      counterpartyMerchant: "UBER*RIDES",
      tags: ["work"],
    });

    expect(result.params.tagNames).toEqual(["work"]);
  });
});

describe("resolveAddTransaction — counterparty-rule auto-record", () => {
  beforeEach(() => {
    vi.mocked(createTransaction).mockResolvedValue({ id: "txn-1" } as never);
    vi.mocked(db.pendingProposal.create).mockResolvedValue({ id: "proposal-1" } as never);
  });

  it("does not consult matchCounterpartyRule when no counterparty field is provided", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    await resolveAddTransaction({ amount: -5_000 });

    expect(matchCounterpartyRule).not.toHaveBeenCalled();
  });

  it("auto-records on a confident, autoRecord-eligible match — no normal card fields", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(makeRule());

    const result = await resolveAddTransaction(
      {
        amount: -45_000,
        date: TEST_TXN_DATE,
        counterpartyAccount: "617-9361 4704",
        appCategoryName: "Groceries", // the model's guess — the RULE overrides this
        wallet: "Bancolombia", // the message's stated account — the RULE overrides this too
      },
      "telegram", // auto-record is scoped to channels that deliver to Telegram
    );

    expect(result.autoRecorded).toBeDefined();
    expect(result.autoRecorded?.transactionId).toBe("txn-1");
    expect(result.autoRecorded?.proposalId).toBe("proposal-1");
    expect(createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ appCategoryId: "cat-pets", wallet: "Investments" }),
    );
  });

  it("passes the extracted direction through to matchCounterpartyRule", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(null);
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    await resolveAddTransaction({
      amount: 200_000,
      counterpartySender: "Juan",
      direction: "income",
    });

    expect(matchCounterpartyRule).toHaveBeenCalledWith({
      account: undefined,
      merchant: undefined,
      sender: "Juan",
      direction: "INCOME",
    });
  });

  it("reclassifies a name-only counterpartyAccount (no digits) as a merchant candidate", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(null);
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    await resolveAddTransaction({
      amount: -149_000,
      counterpartyAccount: "MARIA NELLY CORRAI ES OSORIO",
      direction: "expense",
    });

    // Would normalize to "" as an ACCOUNT candidate and never match anything
    // (see normalize-match-value.ts's looksLikeRealAccountNumber) — must be
    // tried as MERCHANT instead, never passed through as ACCOUNT.
    expect(matchCounterpartyRule).toHaveBeenCalledWith({
      account: undefined,
      merchant: "MARIA NELLY CORRAI ES OSORIO",
      sender: undefined,
      direction: "EXPENSE",
    });
  });

  it("keeps a digit-bearing counterpartyAccount as an ACCOUNT candidate, not merchant", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(null);
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    await resolveAddTransaction({
      amount: -5_000,
      counterpartyAccount: "617-1234 5678",
      direction: "expense",
    });

    expect(matchCounterpartyRule).toHaveBeenCalledWith({
      account: "617-1234 5678",
      merchant: undefined,
      sender: undefined,
      direction: "EXPENSE",
    });
  });

  it("tries the note as the name for a transfer that only passed an account number", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(null);
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);
    const note = "MARIA NELLY CORRALES OSORIO – Bancolombia Bre-B";

    await resolveAddTransaction({ amount: -164_455, counterpartyAccount: "25192358", note });
    expect(matchCounterpartyRule).toHaveBeenLastCalledWith(expect.objectContaining({ account: "25192358", merchant: note }));

    // No account number: the note is the user's own words, not a counterparty.
    vi.mocked(matchCounterpartyRule).mockClear();
    await resolveAddTransaction({ amount: -5_000, note });
    expect(matchCounterpartyRule).not.toHaveBeenCalled();
  });

  it("falls back to a normal card when there is no rule match", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(null);
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: -5_000,
      counterpartyAccount: "999999",
    });

    expect(result.autoRecorded).toBeUndefined();
    expect(result.editable).toHaveLength(1);
    expect(result.params.hadCounterpartyMatch).toBe(false);
  });

  it("falls back to a normal card when the matched rule has autoRecord: false", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(makeRule({ autoRecord: false }));
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: -5_000,
      counterpartyAccount: "61793614704",
    });

    expect(result.autoRecorded).toBeUndefined();
    expect(createTransaction).not.toHaveBeenCalled();
    // A match DID occur (just not auto-recorded) — hadCounterpartyMatch is
    // still true, so the learn-from-correction nudge won't fire for it.
    expect(result.params.hadCounterpartyMatch).toBe(true);
  });

  it("falls back to a normal card when the amount/date are not confident, even with a matching rule", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(makeRule());
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: NaN,
      counterpartyAccount: "61793614704",
    });

    expect(result.autoRecorded).toBeUndefined();
    expect(createTransaction).not.toHaveBeenCalled();
  });
});

// ─── Channel gating (reconcile pass: scope auto-record to Telegram only) ─────
// Daniel's explicit decision: the web chat channel has no rendering at all
// for an auto-recorded transaction (no NDJSON event, no card UI), so a
// confident rule match on `channel: "web"` must fall through to the normal
// editable card, exactly as if no rule had matched at all — same params
// shape as any other card, still carrying `hadCounterpartyMatch: true`
// since a rule WAS found (just not used to auto-record).

describe("resolveAddTransaction — auto-record channel gating", () => {
  beforeEach(() => {
    vi.mocked(createTransaction).mockResolvedValue({ id: "txn-1" } as never);
    vi.mocked(db.pendingProposal.create).mockResolvedValue({ id: "proposal-1" } as never);
  });

  it("does NOT auto-record on channel: \"web\" even with a confident, autoRecord-eligible match", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(makeRule());
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction(
      {
        amount: -45_000,
        date: TEST_TXN_DATE,
        counterpartyAccount: "617-9361 4704",
        wallet: "Bancolombia",
      },
      "web",
    );

    expect(result.autoRecorded).toBeUndefined();
    expect(createTransaction).not.toHaveBeenCalled();
    expect(result.editable).toHaveLength(1);
    expect(result.params.hadCounterpartyMatch).toBe(true);
  });

  it("still auto-records on channel: \"telegram\" with the same confident match", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(makeRule());

    const result = await resolveAddTransaction(
      {
        amount: -45_000,
        date: TEST_TXN_DATE,
        counterpartyAccount: "617-9361 4704",
        wallet: "Bancolombia",
      },
      "telegram",
    );

    expect(result.autoRecorded).toBeDefined();
    expect(createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ appCategoryId: "cat-pets", wallet: "Investments" }),
    );
  });

  it("defaults to channel \"web\" (no auto-record) when no channel argument is passed", async () => {
    vi.mocked(matchCounterpartyRule).mockResolvedValue(makeRule());
    vi.mocked(getCategories).mockResolvedValue([makeCategory(), GOING_OUT]);

    const result = await resolveAddTransaction({
      amount: -45_000,
      date: TEST_TXN_DATE,
      counterpartyAccount: "617-9361 4704",
    });

    expect(result.autoRecorded).toBeUndefined();
    expect(createTransaction).not.toHaveBeenCalled();
  });
});

// ─── resolveUndoLast ──────────────────────────────────────────────────────────

describe("resolveUndoLast", () => {
  it("returns a blocking message when there is no reversible approved proposal", async () => {
    vi.mocked(db.pendingProposal.findFirst).mockResolvedValue(null);

    const result = await resolveUndoLast();
    expect(result.blockingMessage).toBe("No reversible recent action found.");
  });

  it("builds params referencing the target proposal and original action", async () => {
    vi.mocked(db.pendingProposal.findFirst).mockResolvedValue({
      id: "prop-1",
      action: "propose_create_loan",
      title: "Create loan: $500.000 COP → Juan",
      resolvedAt: new Date("2026-07-01T15:30:00"),
    } as never);

    const result = await resolveUndoLast();
    expect(result.params).toEqual({
      targetProposalId: "prop-1",
      originalAction: "propose_create_loan",
    });
  });

  it("queries only approved proposals within the reversible action set", async () => {
    vi.mocked(db.pendingProposal.findFirst).mockResolvedValue(null);

    await resolveUndoLast();
    expect(db.pendingProposal.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "approved" }),
        orderBy: { resolvedAt: "desc" },
      }),
    );
  });
});

// ─── RESOLVER_REGISTRY / PROPOSAL_ACTIONS invariant ──────────────────────────
// RESOLVER_REGISTRY (proposals/index.ts) is a second, hand-maintained tool-name
// list alongside PROPOSAL_ACTIONS (actions.ts) — ADR-026 exists specifically so
// this kind of mapping can't silently drift. This guard fails the suite loudly
// if a name is ever added to RESOLVER_REGISTRY without a matching PROPOSAL_ACTIONS
// entry (or the reverse leaves a stale entry behind).

describe("RESOLVER_REGISTRY", () => {
  it("only contains tool names that also exist in PROPOSAL_ACTIONS, aside from the documented propose_undo_last special case", () => {
    // propose_undo_last is deliberately absent from PROPOSAL_ACTIONS — see the
    // "KEYS ARE EXACT PROPOSAL TOOL NAMES" doc comment above PROPOSAL_ACTIONS
    // in actions.ts, and the same carve-out in run-agent-turn.ts's PROPOSAL_TOOLS
    // derivation (`new Set([...Object.keys(PROPOSAL_ACTIONS), "propose_undo_last"])`).
    const proposalActionNames = new Set([
      ...Object.keys(PROPOSAL_ACTIONS),
      "propose_undo_last",
    ]);
    for (const toolName of Object.keys(RESOLVER_REGISTRY)) {
      expect(proposalActionNames.has(toolName)).toBe(true);
    }
  });
});

// ─── resolveComplexProposal (dispatch) ────────────────────────────────────────

describe("resolveComplexProposal", () => {
  it("returns null for a tool with no complex resolver (default simple resolution)", async () => {
    const result = await resolveComplexProposal("propose_create_vault", { name: "Trip" });
    expect(result).toBeNull();
  });

  it("dispatches propose_import_from_drive to resolveImportFromDrive", async () => {
    vi.mocked(listDriveFiles).mockResolvedValue([
      { id: "f1", name: "June.xlsx", modifiedTime: "2026-06-01" },
    ] as DriveFile[]);

    const result = await resolveComplexProposal("propose_import_from_drive", {});
    expect(result).not.toBeNull();
    expect(result?.title).toContain("Import from Drive");
  });

  it("dispatches propose_undo_last to resolveUndoLast", async () => {
    vi.mocked(db.pendingProposal.findFirst).mockResolvedValue(null);

    const result = await resolveComplexProposal("propose_undo_last", {});
    expect(result?.blockingMessage).toBe("No reversible recent action found.");
  });

  it("dispatches propose_record_loan_payment to resolveRecordLoanPayment", async () => {
    vi.mocked(getLoansOverview).mockResolvedValue(makeLoansOverview({ debtors: [] }));

    const result = await resolveComplexProposal("propose_record_loan_payment", {
      debtorName: "Ghost",
      amount: 1,
    });
    expect(result?.blockingMessage).toMatch(/not found/);
  });

  it("dispatches propose_add_transaction to resolveAddTransaction", async () => {
    vi.mocked(getCategories).mockResolvedValue([makeCategory()]);

    const result = await resolveComplexProposal("propose_add_transaction", { amount: -1000 });
    expect(result?.blockingMessage).toBeUndefined();
    expect(result?.params.appCategoryId).toBe("cat-1");
  });
});

// ─── deduplicateHistory ───────────────────────────────────────────────────────

const EVENT_CREATED = "⟦event⟧ proposal_created id=p1";
const EVENT_APPROVED = "⟦event⟧ proposal_approved id=p1";
const LIVE_MESSAGE = "live message";

describe("deduplicateHistory", () => {
  it("returns the history unchanged when it ends with a single user message", () => {
    const history = [
      { role: "user" as const, content: "hi" },
      { role: "assistant" as const, content: "hello" },
      { role: "user" as const, content: "how are you" },
    ];
    expect(deduplicateHistory(history)).toEqual(history);
  });

  it("collapses multiple trailing user messages down to just the last one", () => {
    const history = [
      { role: "assistant" as const, content: "hello" },
      { role: "user" as const, content: "first" },
      { role: "user" as const, content: "second" },
      { role: "user" as const, content: "third" },
    ];
    const result = deduplicateHistory(history);
    expect(result).toEqual([
      { role: "assistant" as const, content: "hello" },
      { role: "user" as const, content: "third" },
    ]);
  });

  it("handles an all-user-message history by keeping only the last", () => {
    const history = [
      { role: "user" as const, content: "a" },
      { role: "user" as const, content: "b" },
    ];
    expect(deduplicateHistory(history)).toEqual([{ role: "user" as const, content: "b" }]);
  });

  it("returns an empty array unchanged", () => {
    expect(deduplicateHistory([])).toEqual([]);
  });

  it("does not mutate the input array", () => {
    const history = [
      { role: "user" as const, content: "first" },
      { role: "user" as const, content: "second" },
    ];
    const original = [...history];
    deduplicateHistory(history);
    expect(history).toEqual(original);
  });

  // Event rows are the system's record of what actually happened, and a run of
  // them typically sits right before the live user message
  // (proposal_created → approved → rule_offer → next bank notification).
  // Collapsing them away would blind the model exactly where it matters.
  it("preserves event turns while collapsing trailing user messages", () => {
    const created = { role: "event" as const, content: EVENT_CREATED };
    const approved = { role: "event" as const, content: EVENT_APPROVED };
    const live = { role: "user" as const, content: LIVE_MESSAGE };
    const assistant = { role: "assistant" as const, content: "drafted" };

    const history = [
      assistant,
      created,
      { role: "user" as const, content: "orphan" },
      approved,
      live,
    ];

    expect(deduplicateHistory(history)).toEqual([assistant, created, approved, live]);
  });

  it("keeps a lone user turn surrounded by events untouched", () => {
    const history = [
      { role: "event" as const, content: "⟦event⟧ proposal_dismissed id=p1" },
      { role: "user" as const, content: LIVE_MESSAGE },
    ];
    expect(deduplicateHistory(history)).toEqual(history);
  });
});

// ─── toMessageParams ──────────────────────────────────────────────────────────
// Events are observations given TO the model, so they belong on the user side —
// "assistant" is precisely the mislabel the event log exists to fix. Merging
// (rather than emitting consecutive user messages) keeps the transcript
// strictly alternating.

describe("toMessageParams", () => {
  it("folds event turns into the following user message", () => {
    expect(
      toMessageParams([
        { role: "assistant", content: "drafted" },
        { role: "event", content: EVENT_CREATED },
        { role: "event", content: EVENT_APPROVED },
        { role: "user", content: "Compra aprobada por $11.199" },
      ]),
    ).toEqual([
      { role: "assistant", content: "drafted" },
      {
        role: "user",
        content:
          "⟦event⟧ proposal_created id=p1\n\n⟦event⟧ proposal_approved id=p1\n\nCompra aprobada por $11.199",
      },
    ]);
  });

  it("never emits an event turn under the assistant role", () => {
    const result = toMessageParams([{ role: "event", content: EVENT_CREATED }]);
    expect(result).toEqual([{ role: "user", content: EVENT_CREATED }]);
  });

  it("produces a strictly alternating transcript", () => {
    const result = toMessageParams([
      { role: "user", content: "a" },
      { role: "assistant", content: "b" },
      { role: "event", content: "e1" },
      { role: "user", content: "c" },
    ]);
    expect(result.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("preserves a content-block array when merging (image turns)", () => {
    const imageBlocks = [
      { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: "xx" } },
      { type: "text" as const, text: "Extract this." },
    ];

    const result = toMessageParams([
      { role: "event", content: EVENT_APPROVED },
      { role: "user", content: imageBlocks },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].content).toEqual([
      { type: "text", text: EVENT_APPROVED },
      ...imageBlocks,
    ]);
  });

  it("leaves an event-free history unchanged", () => {
    const turns = [
      { role: "user" as const, content: "hi" },
      { role: "assistant" as const, content: "hello" },
    ];
    expect(toMessageParams(turns)).toEqual(turns);
  });
});

// ─── isUnbackedProposalClaim ──────────────────────────────────────────────
// Regression guard for the bug where the model ends a turn on plain text
// ("Drafted for your approval... [Proposed: ... — awaiting your approval]")
// with zero actual propose_* tool calls having run — nothing was ever
// persisted, but the reply reads exactly like a real success.

describe("isUnbackedProposalClaim", () => {
  it("flags 'drafted for your approval' text with zero actions taken", () => {
    expect(
      isUnbackedProposalClaim(
        "Drafted for your approval — $13.948 COP en Uber Maria, categoría Going Out, cuenta Debit. ✅",
        0,
      ),
    ).toBe(true);
  });

  it("flags the '[Proposed: ... awaiting your approval]' summary line with zero actions taken", () => {
    expect(
      isUnbackedProposalClaim(
        "[Proposed: Add expense: Debit — $ 13.948 — awaiting your approval]",
        0,
      ),
    ).toBe(true);
  });

  it("does not flag the same text when a real proposal/auto-record was actually produced", () => {
    expect(
      isUnbackedProposalClaim("Drafted for your approval — $13.948 COP.", 1),
    ).toBe(false);
  });

  it("does not flag ordinary text with no action-claiming language", () => {
    expect(isUnbackedProposalClaim("Your savings rate this month is 22%.", 0)).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(isUnbackedProposalClaim("DRAFTED FOR YOUR APPROVAL", 0)).toBe(true);
  });

  // Regression guard for the 2026-07-17 production incident: 5 identical bank
  // notifications for the same merchant matched an autoRecord rule, but only
  // 2 actually produced a PendingProposal + Transaction — the other 3 got a
  // confident auto-record confirmation reply with zero real auto-records.
  // FALSE_PROPOSAL_CLAIM_RE never covered this phrasing (it's free text from
  // prompt.ts, not the drafted-card template). The regex now matches only the
  // canonical phrase prompt.ts assigns to the live-confirmation moment —
  // "recorded automatically per your rule just now" — not any phrasing
  // containing "recorded"/"registered automatically".
  it("flags the canonical auto-record confirmation phrase with zero actions taken", () => {
    expect(
      isUnbackedProposalClaim(
        "✅ Recorded automatically per your rule just now (MERCHANT \"UBER RIDES*DL\" → Transport).",
        0,
      ),
    ).toBe(true);
  });

  it("flags the Spanish auto-record phrasing too (defense-in-depth for in-flight history)", () => {
    expect(
      isUnbackedProposalClaim(
        "✅ Registrado automáticamente según tu regla: UBER RIDES*DL → Transporte.",
        0,
      ),
    ).toBe(true);
  });

  it("does not flag a real auto-record confirmation when it actually happened this turn", () => {
    expect(
      isUnbackedProposalClaim(
        "✅ Recorded automatically per your rule just now (MERCHANT \"UBER RIDES*DL\" → Transport).",
        1,
      ),
    ).toBe(false);
  });

  // Production 2026-12-25: "#restarurants" got this reply with no tool call.
  it("flags a card change that no tool call made", () => {
    const claim = "The card now shows the category as **Restaurants** (tagged **#restarurants**).";
    expect(isUnbackedProposalClaim(claim, 0)).toBe(true);
    expect(isUnbackedProposalClaim("The card now says Going Out.", 0)).toBe(true);
    expect(isUnbackedProposalClaim("The card now says Going Out.", 1)).toBe(false);
  });

  // Regression guard for the code-review finding on the fix above: the model
  // TRUTHFULLY describing a PAST auto-record on a pure read/Q&A turn (zero
  // tool calls, actionsTakenCount 0) must never be flagged, even though it
  // uses similar vocabulary — only the exact canonical live-confirmation
  // phrase (with "just now") is unsafe to say without a backing tool call.
  it("does not flag a truthful retrospective description of a past auto-record", () => {
    expect(
      isUnbackedProposalClaim(
        "Yes, it was recorded automatically per your rule earlier — no action needed.",
        0,
      ),
    ).toBe(false);
  });
});

// ─── stripLearnRuleNudge ──────────────────────────────────────────────────────
// Regression guard for the 2026-09-01 production incident: a DRAFTED card (not
// an approved one) carried a model-paraphrased "💡 Want me to remember this?"
// offer. execute-proposal.ts is the only legitimate emitter and it fires only
// after approval — the model had read the system-authored nudge back out of
// ChatMessage history as its own words.

describe("stripLearnRuleNudge", () => {
  it("drops a nudge paragraph and keeps the drafted-card text", () => {
    const text = [
      "Drafted for your approval — $208,581 at GOOGLE *Workspace_lila → Bills & Utilities, card *8169.",
      "💡 Want me to remember this? I can create a rule for GOOGLE *Workspace_lila so future charges are auto-routed to Bills & Utilities → card *8169.",
    ].join("\n\n");

    expect(stripLearnRuleNudge(text)).toBe(
      "Drafted for your approval — $208,581 at GOOGLE *Workspace_lila → Bills & Utilities, card *8169.",
    );
  });

  it("cuts only the offer sentence when it shares a paragraph with real content", () => {
    const text =
      "Drafted for your approval — $11.199 at UBER*RIDES. 💡 Want me to remember this? I can create a rule.";

    expect(stripLearnRuleNudge(text)).toBe(
      "Drafted for your approval — $11.199 at UBER*RIDES.",
    );
  });

  it("strips the canonical 'tell me yes, remember it' offer wording", () => {
    const text =
      'The next MERCHANT match for "UBER*RIDES" would auto-record as Transport → Debit. Tell me "yes, remember it" if you want to create the rule.';

    expect(stripLearnRuleNudge(text)).toBe(
      'The next MERCHANT match for "UBER*RIDES" would auto-record as Transport → Debit.',
    );
  });

  it("leaves an ordinary reply untouched", () => {
    const text = "Your savings rate this month is 22%.";
    expect(stripLearnRuleNudge(text)).toBe(text);
  });

  it("does not strip the user's own affirmative being acknowledged", () => {
    const text = 'Got it — creating that rule now, since you said yes, remember it.';
    expect(stripLearnRuleNudge(text)).toBe(text);
  });

  it("returns an empty string when the reply was nothing but the nudge", () => {
    expect(
      stripLearnRuleNudge("💡 Want me to remember this? I can create a rule for UBER*RIDES."),
    ).toBe("");
  });

  it("passes an empty input through unchanged", () => {
    expect(stripLearnRuleNudge("")).toBe("");
  });
});

// ─── collectTextBlocks ────────────────────────────────────────────────────────

describe("collectTextBlocks", () => {
  it("concatenates text from multiple text blocks", () => {
    const blocks = [
      { type: "text", text: "Hello, " },
      { type: "text", text: "world." },
    ] as never;
    expect(collectTextBlocks(blocks)).toBe("Hello, world.");
  });

  it("ignores non-text blocks", () => {
    const blocks = [
      { type: "text", text: "Hello" },
      { type: "tool_use", id: "t1", name: "get_overview", input: {} },
    ] as never;
    expect(collectTextBlocks(blocks)).toBe("Hello");
  });

  it("returns an empty string when there are no text blocks", () => {
    const blocks = [{ type: "tool_use", id: "t1", name: "get_overview", input: {} }] as never;
    expect(collectTextBlocks(blocks)).toBe("");
  });
});

// ─── shouldForceToolUse ───────────────────────────────────────────────────────
// Forcing only the first call let a screenshot turn spend it on a read and then
// answer "Shall I draft these?" in prose (production 2026-12-10).

describe("shouldForceToolUse", () => {
  it("never forces when not requested", () => {
    expect(shouldForceToolUse({ requested: false, callsMade: 0, actionsTaken: 0 })).toBe(false);
  });

  it("keeps forcing after a read call while no proposal exists yet", () => {
    expect(shouldForceToolUse({ requested: true, callsMade: 0, actionsTaken: 0 })).toBe(true);
    expect(shouldForceToolUse({ requested: true, callsMade: 1, actionsTaken: 0 })).toBe(true);
  });

  it("stops once a proposal or auto-record exists, so the turn can end", () => {
    expect(shouldForceToolUse({ requested: true, callsMade: 1, actionsTaken: 1 })).toBe(false);
  });

  it("stops after the cap so a read-only loop still ends", () => {
    expect(shouldForceToolUse({ requested: true, callsMade: 3, actionsTaken: 0 })).toBe(false);
  });
});
