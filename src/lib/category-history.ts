// Reads the user's own past transactions with the same counterparty: which
// categories they gave it, most used first, and the tags they usually add.
// Pure, so the matching rule is tested without a DB (ADR-061, ADR-090).

import {
  counterpartyKeyMatches,
  counterpartyMatchKey,
  MIN_PREFIX_KEY_LENGTH,
  stripProcessorPrefix,
} from "@/lib/normalize-match-value";

export type CategoryHistoryRow = {
  note: string | null;
  appCategoryId: string | null;
  tagNames?: string[];
};

export type CounterpartyHistory = {
  /** Categories given to this counterparty, most used first (ties: most recent first). */
  categoryIds: string[];
  /** Tags on at least half of this counterparty's past transactions. */
  tagNames: string[];
};

export const EMPTY_HISTORY: CounterpartyHistory = { categoryIds: [], tagNames: [] };

/**
 * Text used to pre-filter past transactions in SQL (a cheap `contains`) before
 * the exact key comparison: the first few letters of the counterparty's first
 * word (after any payment processor's prefix), accents dropped. Undefined when
 * the text has no letters or digits.
 */
export function historySearchToken(counterparty: string): string | undefined {
  const word = stripProcessorPrefix(counterparty)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .match(/[\p{L}\p{N}]+/u)?.[0];
  return word ? word.slice(0, MIN_PREFIX_KEY_LENGTH) : undefined;
}

/** Rows whose note names the same counterparty: equal key, or one is a prefix of the other. */
function rowsForCounterparty(rows: CategoryHistoryRow[], counterparty: string): CategoryHistoryRow[] {
  const key = counterpartyMatchKey(counterparty);
  if (!key) return [];
  return rows.filter(({ note }) => {
    if (!note) return false;
    const noteKey = counterpartyMatchKey(note);
    return counterpartyKeyMatches(noteKey, key) || counterpartyKeyMatches(key, noteKey);
  });
}

/** Keys sorted by count, most first; a Map keeps insertion order, so ties keep the earliest seen. */
function byCount(counts: Map<string, number>): string[] {
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/**
 * What the user did before with this counterparty (a past note "Uber" counts
 * for "UBER RIDES"). Rows are expected newest first, so a tie goes to the
 * category used most recently.
 */
export function summarizeCounterpartyHistory(
  rows: CategoryHistoryRow[],
  counterparty: string,
): CounterpartyHistory {
  const matched = rowsForCounterparty(rows, counterparty);
  const categoryCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  for (const { appCategoryId, tagNames } of matched) {
    if (appCategoryId) categoryCounts.set(appCategoryId, (categoryCounts.get(appCategoryId) ?? 0) + 1);
    for (const tag of new Set(tagNames ?? [])) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const usualTags = byCount(tagCounts).filter((tag) => (tagCounts.get(tag) ?? 0) * 2 >= matched.length);
  return { categoryIds: byCount(categoryCounts), tagNames: usualTags };
}

/** The most frequent category for this counterparty, or undefined without history. */
export function pickHistoricalCategoryId(
  rows: CategoryHistoryRow[],
  counterparty: string,
): string | undefined {
  return summarizeCounterpartyHistory(rows, counterparty).categoryIds[0];
}
