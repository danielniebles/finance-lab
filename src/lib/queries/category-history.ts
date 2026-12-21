import { db } from "@/lib/db";
import {
  EMPTY_HISTORY,
  historySearchToken,
  summarizeCounterpartyHistory,
  type CounterpartyHistory,
} from "@/lib/category-history";

// Enough recent rows to see a habit without scanning the whole ledger.
const HISTORY_LIMIT = 200;

/**
 * The categories and usual tags the user gave past transactions with this
 * counterparty (merchant, sender or note text). Transfers are left out: they
 * carry no spending category.
 */
export async function getCounterpartyHistory(counterparty: string): Promise<CounterpartyHistory> {
  const token = historySearchToken(counterparty);
  if (!token) return EMPTY_HISTORY;

  const rows = await db.transaction.findMany({
    where: {
      note: { contains: token, mode: "insensitive" },
      appCategoryId: { not: null },
      isTransfer: false,
    },
    orderBy: { date: "desc" },
    take: HISTORY_LIMIT,
    select: { note: true, appCategoryId: true, tags: { select: { name: true } } },
  });
  return summarizeCounterpartyHistory(
    rows.map((r) => ({ note: r.note, appCategoryId: r.appCategoryId, tagNames: r.tags.map((t) => t.name) })),
    counterparty,
  );
}

/** The category the user has most often given this counterparty, or undefined without history. */
export async function getHistoricalCategoryId(counterparty: string): Promise<string | undefined> {
  return (await getCounterpartyHistory(counterparty)).categoryIds[0];
}
