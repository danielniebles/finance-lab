import { db } from "@/lib/db";
import { getFinancialPeriodBounds } from "@/lib/financial-period-utils";
import type { TransactionSource } from "@/generated/prisma";
import type { TagOption } from "@/lib/queries/tags";

export type LedgerGroupBy = "day" | "category" | "wallet";

export type LedgerFilters = {
  category?: string; // AppCategory name (resolved, not an id)
  // Legacy exact-label filter (ADR-035 era). No longer applied by matchesWallet
  // (Wallet.name values from ADR-036/037 don't match this MoneyLover payment-method
  // label space at all — see .scratch/wallet-ledger-filter-fix.md). Kept only so
  // existing UI (ledger-controls.tsx's WalletSelect, a Frontend-owned follow-up)
  // still type-checks pending its migration to walletId.
  wallet?: string;
  walletId?: string; // Wallet.id — the real wallet-partition filter (ADR-036/037)
  type?: "expense" | "income"; // amount sign
  search?: string; // note contains, case-insensitive
  tagId?: string; // Tag.id — a transaction matches if it carries this tag
};

export type LedgerItem = {
  id: string;
  date: Date;
  amount: number;
  // Legacy MoneyLover wallet label — retained as the edit-form/display fallback
  // (transaction-row.tsx binds an editable text input to this field, which
  // resolveWalletId() re-resolves into walletId server-side on save). Not used
  // for wallet filtering/grouping anymore — see walletId/walletName below.
  wallet: string;
  walletId: string | null;
  // Resolved Wallet.name via walletId's relation; null iff walletId is null.
  // walletColor is the bank's (SavingsAccount) colour, else the wallet's own —
  // same rule as the ledger's wallet chips; null when neither is set.
  walletName: string | null;
  walletColor: string | null;
  note: string | null;
  categoryName: string | null;
  // Effective category's style overrides (Category icon & color picker).
  // Null means "auto" — Frontend derives the display icon/color from
  // categoryName via getCategoryStyle(); non-null is an explicit override
  // from the same AppCategory row categoryName was resolved from.
  categoryIcon: string | null;
  categoryColor: string | null;
  source: TransactionSource;
  tags: TagOption[];
  // One leg of a wallet-to-wallet transfer (createWalletTransfer) — still
  // shown in the raw list/groups, but excluded from monthTotalIncome/Expense
  // below (a transfer is neither real income nor real spending).
  isTransfer: boolean;
  /**
   * "Loan to Javier" / "Repayment from Javier" when a loan or repayment owns
   * this transaction (ADR-060) — it's then changed from Loans, not here.
   */
  loanLink: string | null;
  /** Own installment slots an own "Pay all" paid through this transaction (ADR-060). */
  paidSlots: number;
  /** The vault this transaction moved money into (and the income split it came from): deleting it takes the vault entry too (ADR-074). */
  vaultLink: { vaultName: string; incomeName: string | null } | null;
};

export type LedgerGroup = {
  key: string;
  label: string;
  subtotal: number;
  items: LedgerItem[];
};

export type CategorySummaryRow = { name: string; total: number; count: number };

export type TransactionListResult = {
  groups: LedgerGroup[];
  monthTotalExpense: number;
  monthTotalIncome: number;
  categorySummary: CategorySummaryRow[];
  // Transactions in the wallet scope (walletId only, no other filter) — the
  // "of N" in the ledger toolbar's "2 of 17".
  scopeCount: number;
};

const UNCATEGORIZED_KEY = "uncategorized";
const UNCATEGORIZED_LABEL = "Sin categoría";
export const UNASSIGNED_WALLET_KEY = "unassigned";
export const UNASSIGNED_WALLET_LABEL = "Sin asignar";

type RawAppCategory = { name: string; icon: string | null; color: string | null };

type RawTransaction = {
  id: string;
  date: Date;
  amount: number;
  wallet: string;
  walletId: string | null;
  walletRef: { name: string; color: string | null; account: { color: string | null } | null } | null;
  note: string | null;
  source: TransactionSource;
  appCategory: RawAppCategory | null;
  moneyLoverCategory: { mapping: { appCategory: RawAppCategory } | null } | null;
  tags: TagOption[];
  isTransfer: boolean;
  loan: { debtor: { name: string } } | null;
  loanPayments: { loan: { debtor: { name: string } } }[];
  _count: { installmentPayments: number };
  vaultEntry: { vault: { name: string }; incomeAllocation: { receipt: { schedule: { name: string } } } | null } | null;
};

// Category resolution rule (ADR-030), applied everywhere a transaction's
// effective category is read: direct appCategoryId (MANUAL) wins, else fall
// back to the MoneyLoverCategory's mapping (MONEYLOVER). Mirrors
// getMonthlyAnalysis's buildSpendByCategory in src/lib/queries/expenses.ts.
// name/icon/color are always read off this SAME resolved row — never mixed
// across the direct and mapped sources.
function resolveAppCategory(t: RawTransaction): RawAppCategory | null {
  return t.appCategory ?? t.moneyLoverCategory?.mapping?.appCategory ?? null;
}

// Bank (SavingsAccount) colour first, then the wallet's own — see LedgerItem.walletColor.
function walletColorOf(t: RawTransaction): string | null {
  return t.walletRef?.account?.color ?? t.walletRef?.color ?? null;
}

function loanLinkOf(t: RawTransaction): string | null {
  if (t.loan) return `Loan to ${t.loan.debtor.name}`;
  const repaid = t.loanPayments[0];
  return repaid ? `Repayment from ${repaid.loan.debtor.name}` : null;
}

function toLedgerItem(t: RawTransaction): LedgerItem {
  const category = resolveAppCategory(t);
  return {
    id: t.id,
    date: t.date,
    amount: t.amount,
    wallet: t.wallet,
    walletId: t.walletId,
    walletName: t.walletRef?.name ?? null,
    walletColor: walletColorOf(t),
    note: t.note,
    categoryName: category?.name ?? null,
    categoryIcon: category?.icon ?? null,
    categoryColor: category?.color ?? null,
    source: t.source,
    tags: t.tags,
    isTransfer: t.isTransfer,
    loanLink: loanLinkOf(t),
    paidSlots: t._count.installmentPayments,
    vaultLink: t.vaultEntry
      ? { vaultName: t.vaultEntry.vault.name, incomeName: t.vaultEntry.incomeAllocation?.receipt.schedule.name ?? null }
      : null,
  };
}

// Spanish short date label matching the design spec's example ("Mié 8 jul").
// Intl's default `format()` output for es-CO inserts ", " / " de " separators
// ("mié, 8 de jul") which doesn't match the spec, so the parts are assembled
// by hand instead.
function formatDayLabel(date: Date): string {
  const parts = new Intl.DateTimeFormat("es-CO", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = get("weekday");
  const capitalized = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capitalized} ${get("day")} ${get("month")}`;
}

// Sortable yyyy-mm-dd key from LOCAL date components (mirrors
// financial-period-utils.ts's use of local Date construction) — avoids UTC
// off-by-one-day drift.
function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function matchesCategory(item: LedgerItem, category?: string): boolean {
  return !category || item.categoryName === category;
}

function matchesWallet(item: LedgerItem, walletId?: string): boolean {
  return !walletId || item.walletId === walletId;
}

function matchesType(item: LedgerItem, type?: "expense" | "income"): boolean {
  if (type === "expense") return item.amount < 0;
  if (type === "income") return item.amount > 0;
  return true;
}

// Note or tag name, case-insensitive; a leading "#" searches tags only.
function matchesSearch(item: LedgerItem, search?: string): boolean {
  const needle = search?.trim().toLowerCase();
  if (!needle) return true;
  const tagNeedle = needle.replace(/^#/, "");
  const inTags = item.tags.some((t) => t.name.toLowerCase().includes(tagNeedle));
  if (needle.startsWith("#")) return inTags;
  return inTags || (item.note ?? "").toLowerCase().includes(needle);
}

function matchesTag(item: LedgerItem, tagId?: string): boolean {
  return !tagId || item.tags.some((t) => t.id === tagId);
}

function matchesFilters(item: LedgerItem, filters?: LedgerFilters): boolean {
  if (!filters) return true;
  return (
    matchesCategory(item, filters.category) &&
    matchesWallet(item, filters.walletId) &&
    matchesType(item, filters.type) &&
    matchesSearch(item, filters.search) &&
    matchesTag(item, filters.tagId)
  );
}

function sumAmounts(items: LedgerItem[]): number {
  return items.reduce((sum, item) => sum + item.amount, 0);
}

function buildDayGroups(items: LedgerItem[]): LedgerGroup[] {
  const byDay = new Map<string, LedgerItem[]>();
  for (const item of items) {
    const key = dayKey(item.date);
    const bucket = byDay.get(key) ?? [];
    bucket.push(item);
    byDay.set(key, bucket);
  }
  return [...byDay.entries()]
    .map(([key, dayItems]) => ({
      key,
      label: formatDayLabel(dayItems[0].date),
      subtotal: sumAmounts(dayItems),
      items: dayItems,
    }))
    .sort((a, b) => b.key.localeCompare(a.key)); // newest first
}

// Shared by "category" and "wallet" grouping — both key/label off a single
// resolved string per item and sort by |subtotal| descending.
function buildKeyedGroups(
  items: LedgerItem[],
  keyOf: (item: LedgerItem) => { key: string; label: string },
): LedgerGroup[] {
  const byKey = new Map<string, { label: string; items: LedgerItem[] }>();
  for (const item of items) {
    const { key, label } = keyOf(item);
    const bucket = byKey.get(key) ?? { label, items: [] };
    bucket.items.push(item);
    byKey.set(key, bucket);
  }
  return [...byKey.entries()]
    .map(([key, { label, items: groupItems }]) => ({
      key,
      label,
      subtotal: sumAmounts(groupItems),
      items: groupItems,
    }))
    .sort((a, b) => Math.abs(b.subtotal) - Math.abs(a.subtotal));
}

function buildGroups(items: LedgerItem[], groupBy: LedgerGroupBy): LedgerGroup[] {
  if (groupBy === "day") return buildDayGroups(items);
  if (groupBy === "category") {
    return buildKeyedGroups(items, (item) =>
      item.categoryName
        ? { key: item.categoryName, label: item.categoryName }
        : { key: UNCATEGORIZED_KEY, label: UNCATEGORIZED_LABEL },
    );
  }
  return buildKeyedGroups(items, (item) =>
    item.walletId && item.walletName
      ? { key: item.walletId, label: item.walletName }
      : { key: UNASSIGNED_WALLET_KEY, label: UNASSIGNED_WALLET_LABEL },
  );
}

// Flat per-category totals across the items matching every filter EXCEPT
// category (see getTransactionList) — selecting a category must not hide the
// other chips. Unlike monthTotalExpense/Income below, wallet/type/search/tag
// do narrow it.
// Uncategorized transactions are excluded here (this panel lists named
// categories only); groupBy="category" mode still buckets them separately.
function computeCategorySummary(items: LedgerItem[]): CategorySummaryRow[] {
  const byName = new Map<string, { total: number; count: number }>();
  for (const item of items) {
    if (!item.categoryName) continue;
    const entry = byName.get(item.categoryName) ?? { total: 0, count: 0 };
    entry.total += item.amount;
    entry.count += 1;
    byName.set(item.categoryName, entry);
  }
  return [...byName.entries()]
    .map(([name, { total, count }]) => ({ name, total, count }))
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
}

/**
 * Granular transaction ledger for one financial month — grouped by day,
 * category, or wallet, with optional filters. Date-range scoped exactly like
 * getMonthlyAnalysis (ADR-030), so MANUAL rows with no ImportBatch are
 * included alongside MoneyLover rows.
 *
 * monthTotalExpense/monthTotalIncome are always computed from the FULL
 * month's transactions and ignore category/type/search filters (so this
 * view's header band stays consistent with getMonthlyAnalysis's totals for
 * the same month no matter what the user has filtered the list down to) —
 * EXCEPT walletId, which does scope them: when filters.walletId is set, both
 * totals reflect only that wallet's transactions for the month (still the
 * whole month, just restricted to one wallet's balance), since the header
 * band is expected to track the selected wallet. Wallet-to-wallet transfer
 * legs (isTransfer) are excluded from both totals but still appear in the
 * groups/list below — mirrors getMonthlyAnalysis's exclusion.
 */
export async function getTransactionList(
  month: number,
  year: number,
  groupBy: LedgerGroupBy = "day",
  filters?: LedgerFilters,
): Promise<TransactionListResult> {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { start, end } = getFinancialPeriodBounds(month, year, startDay);

  const transactions = await db.transaction.findMany({
    where: { date: { gte: start, lt: end } },
    include: {
      appCategory: true,
      moneyLoverCategory: { include: { mapping: { include: { appCategory: true } } } },
      walletRef: { select: { name: true, color: true, account: { select: { color: true } } } },
      tags: { select: { id: true, name: true, color: true } },
      loan: { select: { debtor: { select: { name: true } } } },
      loanPayments: { take: 1, select: { loan: { select: { debtor: { select: { name: true } } } } } },
      _count: { select: { installmentPayments: true } },
      vaultEntry: {
        select: { vault: { select: { name: true } }, incomeAllocation: { select: { receipt: { select: { schedule: { select: { name: true } } } } } } },
      },
    },
    orderBy: { date: "desc" },
  });

  const allItems = transactions.map(toLedgerItem);

  // Only walletId scopes the two month totals (see JSDoc above); category/
  // type/search stay whole-month by design, so this set is NOT filteredItems.
  const walletScopedItems = allItems.filter((item) => matchesWallet(item, filters?.walletId));

  const monthTotalIncome = walletScopedItems
    .filter((item) => item.amount > 0 && !item.isTransfer)
    .reduce((sum, item) => sum + item.amount, 0);
  const monthTotalExpense = walletScopedItems
    .filter((item) => item.amount < 0 && !item.isTransfer)
    .reduce((sum, item) => sum + Math.abs(item.amount), 0);

  const filteredItems = allItems.filter((item) => matchesFilters(item, filters));
  const summaryItems = filters?.category
    ? allItems.filter((item) => matchesFilters(item, { ...filters, category: undefined }))
    : filteredItems;

  return {
    groups: buildGroups(filteredItems, groupBy),
    monthTotalExpense,
    monthTotalIncome,
    categorySummary: computeCategorySummary(summaryItems),
    scopeCount: walletScopedItems.length,
  };
}

/**
 * Transactions per wallet id over one financial month, ignoring every ledger
 * filter — drives which wallets get a quick-filter chip (walletChips).
 */
export async function getWalletActivity(month: number, year: number): Promise<Record<string, number>> {
  const startDay = parseInt(process.env.FINANCIAL_MONTH_START_DAY ?? "1", 10);
  const { start, end } = getFinancialPeriodBounds(month, year, startDay);
  const rows = await db.transaction.groupBy({
    by: ["walletId"],
    where: { date: { gte: start, lt: end }, walletId: { not: null } },
    _count: { _all: true },
  });
  const activity: Record<string, number> = {};
  for (const row of rows) {
    if (row.walletId) activity[row.walletId] = row._count._all;
  }
  return activity;
}
