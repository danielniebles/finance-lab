// Batch proposal resolver for propose_add_transactions_batch (ADR-034 —
// credit-card screenshot ingestion). Mirrors proposals/transactions.ts's
// shape (category guess/shortlist reused verbatim, exported from there) but
// resolves a whole LIST of items instead of one, and additionally resolves a
// batch-level wallet that pays every included item (`walletId`). `cardLabel` is
// only the card's name: a card and a wallet can share one ("Rappi", "Nu"), so
// it never picks the wallet (ADR-088).
//
// Per-item category resolution: a counterparty rule lookup by vendor first
// (treating `vendor` as the MERCHANT candidate, direction always EXPENSE —
// card purchases are never income); failing that, the model's own per-row
// appCategoryName guess (its knowledge of the vendor, e.g. "Rappi" → Going
// Out) resolved via the same resolveCategoryGuess/buildCategoryShortlist a
// normal propose_add_transaction card uses; failing that (no guess or no
// match), the vendor's category history, then categories[0] (ADR-061). Only the rule's
// appCategoryId is borrowed — NOT its wallet: every included row's wallet is
// the batch-level one, a deliberate difference from the
// single-transaction ADR-033 auto-record flow (see docs/decisions.md ADR-034).

import { getCategories } from "@/lib/queries/expenses";
import { matchCounterpartyRule } from "@/lib/queries/counterparty-rules";
import { listPayingWallets } from "@/lib/resolve-wallet";
import { formatCOP } from "@/lib/format";
import { blockingProposal, buildResolvedProposal, type ResolvedProposal } from "./shared";
import { findCategoryByName, resolveFallbackCategory } from "./transactions";
import type { BatchDescriptor, BatchItem } from "../types";

type RawBatchItem = {
  vendor?: string;
  amount?: number;
  date?: string;
  appCategoryName?: string;
  scratched?: boolean;
  pending?: boolean;
};

/**
 * Resolves one raw vision-extracted item into a BatchItem: category from a
 * matching counterparty rule first (by vendor, direction always EXPENSE —
 * card purchases are never income), else the model's own per-row
 * appCategoryName guess (resolved the same way resolveAddTransaction's
 * normal card resolves its guess), else the shared no-name fallback
 * (vendor history, then categories[0]). `included` is purely `!scratched` — scratch-out
 * detection is entirely the model's job, this resolver only reads whatever
 * boolean it sent.
 */
async function resolveBatchItem(
  raw: RawBatchItem,
  categories: Awaited<ReturnType<typeof getCategories>>,
): Promise<BatchItem> {
  const vendor = raw.vendor ?? "?";
  const amount = Number(raw.amount);

  const rule = await matchCounterpartyRule({
    merchant: vendor,
    direction: "EXPENSE",
  });

  const appCategoryId =
    rule?.appCategoryId ??
    findCategoryByName(categories, raw.appCategoryName)?.id ??
    (await resolveFallbackCategory(categories, raw.vendor)).id;

  return {
    vendor,
    amount,
    date: raw.date,
    appCategoryId,
    included: !raw.scratched,
    ...(raw.scratched ? { scratchDetected: true } : {}),
    // Pending rows stay included: they will post as expenses, and the user
    // decides on the card whether to add them now.
    ...(raw.pending ? { pendingDetected: true } : {}),
  };
}

/** The wallet the user named, else the default spending one; undefined when the name matches none. */
function findPayingWallet(options: { id: string; label: string }[], name?: string) {
  if (!name) return options[0];
  return options.find((option) => option.label.toLowerCase() === name.trim().toLowerCase());
}

function formatItemLine(item: BatchItem, categoryLabel: string): string {
  const marker = item.included ? "✓" : "✕ (crossed out)";
  return `${marker} ${item.vendor} ${formatCOP(-Math.abs(item.amount))} → ${categoryLabel}`;
}

/** Sum of |amount| across included items only — the "move to pocket" total. */
export function computeBatchTotal(batch: BatchDescriptor): number {
  return batch.items.filter((i) => i.included).reduce((sum, i) => sum + Math.abs(i.amount), 0);
}

/**
 * Builds title + fields from the CURRENT batch state. Used both at
 * proposal-creation time and after every batch mutation (toggle/edit
 * category/set wallet) so the re-rendered card is always derived from
 * one place — exported for apply-batch-edit.ts.
 */
export function buildBatchDisplay(
  batch: BatchDescriptor,
): { title: string; fields: { label: string; value: string }[] } {
  const includedCount = batch.items.filter((i) => i.included).length;
  const total = computeBatchTotal(batch);
  const title = `Add transactions batch: ${batch.cardLabel} — ${includedCount} items, ${formatCOP(total)}`;

  const wallet = batch.walletOptions?.find((option) => option.id === batch.walletId);
  const categoryById = new Map(batch.categoryOptions.map((c) => [c.id, c.label]));
  const lines = batch.items.map((item) =>
    formatItemLine(item, categoryById.get(item.appCategoryId) ?? "?"),
  );
  const fields: { label: string; value: string }[] = [
    { label: "Card", value: batch.cardLabel },
    ...(wallet ? [{ label: "Paid from", value: wallet.label }] : []),
    { label: "Transactions", value: lines.join("\n") },
    { label: "Included", value: `${includedCount}` },
    { label: "Total", value: formatCOP(total) },
  ];

  return { title, fields };
}

export async function resolveAddTransactionsBatch(
  input: Record<string, unknown>,
): Promise<ResolvedProposal> {
  const rawItems = (input.items as RawBatchItem[] | undefined) ?? [];
  const cardLabel = (input.cardLabel as string | undefined) ?? "Card";

  if (rawItems.length === 0) {
    return blockingProposal(
      "Add transactions batch",
      "No items were extracted from the screenshot. Ask the user to resend a clearer photo.",
      input,
    );
  }

  const categories = await getCategories();
  if (categories.length === 0) {
    return blockingProposal(
      "Add transactions batch",
      "No categories exist yet. Ask the user to create at least one AppCategory in Settings before adding transactions.",
      input,
    );
  }

  const items = await Promise.all(rawItems.map((raw) => resolveBatchItem(raw, categories)));
  const categoryOptions = categories.map((c) => ({ id: c.id, label: c.name }));
  const walletOptions = await listPayingWallets();
  const walletName = input.walletName as string | undefined;
  const wallet = findPayingWallet(walletOptions, walletName);
  if (!wallet && walletName) {
    return blockingProposal(
      "Add transactions batch",
      `No wallet is called "${walletName}". Options: ${walletOptions.map((w) => w.label).join(", ")}. If the user didn't name the wallet that pays, call again without walletName; otherwise ask which one.`,
      input,
    );
  }

  const batch: BatchDescriptor = {
    cardLabel,
    walletId: wallet?.id,
    items,
    categoryOptions,
    walletOptions,
  };

  const params: Record<string, unknown> = { batch };
  const { title, fields } = buildBatchDisplay(batch);

  return buildResolvedProposal(params, title, fields);
}
