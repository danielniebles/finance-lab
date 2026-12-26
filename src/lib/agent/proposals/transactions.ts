// Transaction proposal resolver (propose_add_transaction). Mirrors the shape
// of proposals/accounts.ts: name resolution against real data, blockingProposal
// / buildResolvedProposal from ./shared. Two additions over accounts.ts:
// this resolver also builds the `editable` shortlist for the category field
// (ADR-031) — category is never a blocking field here, since the whole point
// of the one-shot bank-message flow (Part D / prompt.ts) is zero clarifying
// questions for category; an unresolved guess just falls back to a default —
// and it consults CounterpartyRule matches (ADR-033): on a confident,
// autoRecord-eligible match, it short-circuits into the auto-record path
// instead of building a normal editable card.

import { getCategories, type CategoryOption } from "@/lib/queries/expenses";
import { matchCounterpartyRule } from "@/lib/queries/counterparty-rules";
import { getCounterpartyHistory, getHistoricalCategoryId } from "@/lib/queries/category-history";
import { EMPTY_HISTORY, type CounterpartyHistory } from "@/lib/category-history";
import { getTagsByNames } from "@/lib/queries/tags";
import { looksLikeRealAccountNumber } from "@/lib/normalize-match-value";
import { formatCOP } from "@/lib/format";
import { blockingProposal, buildResolvedProposal, type ResolvedProposal } from "./shared";
import type { EditableOption } from "../types";
import { autoRecordFromRule, isConfidentTransaction } from "../auto-record-transaction";
import { appTodayISO } from "@/lib/financial-period-utils";

const OTHER_OPTION: EditableOption = { id: "__other__", label: "Other…" };
const SHORTLIST_SIZE = 5; // resolved guess + up to 4 more, then __other__

/**
 * Resolve `appCategoryName` (the model's guess) to a real AppCategory id.
 * Case-insensitive exact match first, then partial/contains match — same
 * order as proposals/loans.ts's resolveCreateLoan name resolution. Falls back
 * to the first category alphabetically when the name is missing or matches
 * nothing — never blocks, since category is editable on the card. The
 * resolvers use findCategoryByName + resolveFallbackCategory instead, which
 * try the counterparty's history before that last resort.
 */
export function resolveCategoryGuess(
  categories: CategoryOption[],
  appCategoryName: string | undefined,
): CategoryOption {
  return findCategoryByName(categories, appCategoryName) ?? categories[0];
}

/** The model's category name resolved to a real category, or undefined when it names none. */
export function findCategoryByName(
  categories: CategoryOption[],
  appCategoryName: string | undefined,
): CategoryOption | undefined {
  const name = appCategoryName?.toLowerCase().trim();
  if (!name) return undefined;
  return (
    categories.find((c) => c.name.toLowerCase() === name) ??
    categories.find((c) => c.name.toLowerCase().includes(name))
  );
}

/**
 * Category for a transaction the model's guess couldn't place (ADR-061): the
 * one the user most often gave this counterparty before, else the first
 * category alphabetically as a last resort.
 */
export async function resolveFallbackCategory(
  categories: CategoryOption[],
  counterparty: string | undefined,
): Promise<CategoryOption> {
  if (counterparty?.trim()) {
    const historicalId = await getHistoricalCategoryId(counterparty);
    const historical = categories.find((c) => c.id === historicalId);
    if (historical) return historical;
  }
  return categories[0];
}

/**
 * Build the editable shortlist: the resolved guess first, then the `preferred`
 * categories (the counterparty's history, then the model's own guess, ADR-090),
 * then alphabetical ones to fill it (getCategories() is already name-sorted),
 * then the synthetic "Other…" option always last.
 *
 * Exported for reuse by proposals/transactions-batch.ts (ADR-034) — the
 * batch's per-item `categoryOptions` shortlist reuses this exact heuristic.
 */
export function buildCategoryShortlist(
  categories: CategoryOption[],
  guess: CategoryOption,
  preferredIds: string[] = [],
): EditableOption[] {
  const picked = [guess];
  const add = (c: CategoryOption | undefined) => {
    if (c && picked.length < SHORTLIST_SIZE && !picked.some((p) => p.id === c.id)) picked.push(c);
  };
  for (const id of preferredIds) add(categories.find((c) => c.id === id));
  for (const c of categories) add(c);
  return [...picked.map((c) => ({ id: c.id, label: c.name })), OTHER_OPTION];
}

/**
 * Falls back to a note derived from whichever counterparty field the model
 * extracted (merchant > sender > account) when the model left `note` empty —
 * bank-notification proposals otherwise land with a blank note even though
 * the merchant/sender was already pulled out for rule-matching. Preference
 * order matches the field's own likely specificity: a merchant name reads
 * better as a note than a raw account number.
 */
function deriveFallbackNote(input: Record<string, unknown>, note: string | undefined): string | undefined {
  if (note?.trim()) return note;
  const merchant = input.counterpartyMerchant as string | undefined;
  const sender = input.counterpartySender as string | undefined;
  const account = input.counterpartyAccount as string | undefined;
  if (merchant?.trim()) return merchant.trim();
  if (sender?.trim()) return sender.trim();
  if (account?.trim()) return `Account ${account.trim()}`;
  return undefined;
}

function normalizeTagName(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Resolves the model's extracted #hashtags (tool input's `tags` array)
 * against real Tag rows. `tagNames` is returned regardless of whether each
 * one matched an existing row — an unmatched name is just a tag that gets
 * created on the fly at write time (setTransactionTags' connectOrCreate),
 * same as typing a new name into the manual TagsField. `categoryOverrideId`
 * is the first matched tag (in the order given) that has a
 * defaultAppCategoryId — this only feeds the LLM-guess fallback in
 * buildNormalTransactionCard, it never overrides an explicit
 * CounterpartyRule match (see resolveAddTransaction), which stays
 * authoritative.
 */
export async function resolveTags(
  rawTags: unknown,
): Promise<{ tagNames: string[]; categoryOverrideId?: string }> {
  const names = Array.isArray(rawTags)
    ? [...new Set(rawTags.map((t) => normalizeTagName(String(t))).filter(Boolean))]
    : [];
  if (names.length === 0) return { tagNames: [] };

  const matches = await getTagsByNames(names);
  const categoryOverrideId = names
    .map((name) => matches.find((m) => m.name === name)?.defaultAppCategoryId)
    .find((id): id is string => Boolean(id));

  return { tagNames: names, categoryOverrideId };
}

/**
 * Who the money moved with, as the rule lookup takes it.
 *
 * A counterpartyAccount value with no digits at all (see
 * looksLikeRealAccountNumber) is reclassified as a merchant candidate
 * instead of dropped or matched as-is — otherwise a name-only "account"
 * (a named-recipient transfer with no real account number) could never
 * match ANY rule, ACCOUNT-typed or otherwise.
 *
 * A transfer with an account number and no name tries the note as the name:
 * the model sometimes writes the recipient only there (ADR-098). Without an
 * account number the note is the user's own words, so it never picks a rule.
 */
function ruleCandidates(input: Record<string, unknown>): { account?: string; merchant?: string; sender?: string } {
  const rawAccount = input.counterpartyAccount as string | undefined;
  const merchant = input.counterpartyMerchant as string | undefined;
  const sender = input.counterpartySender as string | undefined;

  if (!rawAccount) return { merchant, sender };
  if (!looksLikeRealAccountNumber(rawAccount)) return { merchant: merchant ?? rawAccount, sender };
  const nameInNote = sender ? undefined : (input.note as string | undefined);
  return { account: rawAccount, merchant: merchant ?? nameInNote, sender };
}

/**
 * Looks up a CounterpartyRule from whichever extraction fields the model
 * populated on this turn (counterpartyAccount/Merchant/Sender + direction).
 * Returns null immediately if no candidate field is present at all — the
 * common case for a typed-in-chat transaction with no bank-message
 * counterparty to extract.
 */
async function lookupRuleFromInput(input: Record<string, unknown>, amount: number) {
  const { account, merchant, sender } = ruleCandidates(input);
  if (!account && !merchant && !sender) return null;

  const direction =
    (input.direction as "expense" | "income" | undefined) ?? (amount < 0 ? "expense" : "income");

  return matchCounterpartyRule({
    account,
    merchant,
    sender,
    direction: direction === "income" ? "INCOME" : "EXPENSE",
  });
}

/** Who the money went to or came from, for the history lookup: merchant > sender > note. */
function historyCounterparty(input: Record<string, unknown>, note: string | undefined): string | undefined {
  const merchant = (input.counterpartyMerchant as string | undefined)?.trim();
  const sender = (input.counterpartySender as string | undefined)?.trim();
  return merchant || sender || note;
}

/** The counterparty's past categories and tags; empty when the message names no one. */
async function lookupHistory(counterparty: string | undefined): Promise<CounterpartyHistory> {
  return counterparty?.trim() ? getCounterpartyHistory(counterparty) : EMPTY_HISTORY;
}

/**
 * The card's category (ADR-090): a hashtag's default category (a
 * user-configured mapping), then what the user gave this counterparty before,
 * then the model's own guess, then the first category. An explicit
 * CounterpartyRule match never gets here: it short-circuits into auto-record.
 */
function pickCardCategory(
  categories: CategoryOption[],
  history: CounterpartyHistory,
  modelGuess: CategoryOption | undefined,
  categoryOverrideId: string | undefined,
): CategoryOption {
  const byId = (id: string | undefined) => (id ? categories.find((c) => c.id === id) : undefined);
  return byId(categoryOverrideId) ?? byId(history.categoryIds[0]) ?? modelGuess ?? categories[0];
}

type NormalCardArgs = {
  input: Record<string, unknown>;
  amount: number;
  date: string;
  wallet: string;
  note: string | undefined;
  hadCounterpartyMatch: boolean;
  tagNames: string[];
  categoryOverrideId?: string;
};

/**
 * Builds the normal Phase 1 editable proposal card — the fallback path when
 * there's no confident, autoRecord-eligible rule match. Split out of
 * resolveAddTransaction to keep that function's cyclomatic complexity under
 * budget; this is pure "assemble params/title/fields/editable" with no
 * additional branching of its own beyond the category guess/blocking check.
 */
async function buildNormalTransactionCard(args: NormalCardArgs): Promise<ResolvedProposal> {
  const { input, amount, date, wallet, note, hadCounterpartyMatch, categoryOverrideId } = args;
  const appCategoryName = input.appCategoryName as string | undefined;

  const categories = await getCategories();
  if (categories.length === 0) {
    return blockingProposal(
      "Add transaction",
      "No categories exist yet. Ask the user to create at least one AppCategory in Settings before adding transactions.",
      input,
    );
  }
  const history = await lookupHistory(historyCounterparty(input, note));
  const modelGuess = findCategoryByName(categories, appCategoryName);
  const guess = pickCardCategory(categories, history, modelGuess, categoryOverrideId);
  // No hashtag in the message: the tags this counterparty usually carries.
  const tagNames = args.tagNames.length > 0 ? args.tagNames : history.tagNames;

  const params: Record<string, unknown> = {
    amount,
    date,
    appCategoryId: guess.id,
    wallet,
    note: note ?? null,
    tagNames,
    // Not rendered on the card (formatting.ts skipKeys) — read back after
    // approval by execute-proposal.ts's learn-from-correction nudge (ADR-033)
    // to decide whether to offer "remember this" (only when there was no
    // rule at all, not merely "not auto-recorded") and to know which
    // counterparty value to suggest remembering.
    hadCounterpartyMatch,
    counterpartyAccount: input.counterpartyAccount ?? null,
    counterpartyMerchant: input.counterpartyMerchant ?? null,
    counterpartySender: input.counterpartySender ?? null,
  };

  const direction = amount < 0 ? "expense" : "income";
  const title = `Add ${direction}: ${wallet} — ${formatCOP(Math.abs(amount))}`;
  const fields: { label: string; value: string }[] = [
    { label: "Amount", value: formatCOP(amount) },
    { label: "Date", value: date },
    { label: "Wallet", value: wallet },
    { label: "Notes", value: note ?? "—" },
    ...(tagNames.length > 0 ? [{ label: "Tags", value: tagNames.map((t) => `#${t}`).join(" ") }] : []),
  ];

  const preferredIds = [...history.categoryIds, ...(modelGuess ? [modelGuess.id] : [])];
  const editable: EditableOption[] = buildCategoryShortlist(categories, guess, preferredIds);

  return buildResolvedProposal(params, title, fields, [
    {
      field: "appCategoryId",
      label: "Category",
      selectedId: guess.id,
      options: editable,
    },
  ]);
}

// Channels that tell the user about an auto-recorded transaction: "telegram"
// with its own message (the live chat and whatever ingest delivers there),
// "shortcut" (ingested for the web chat) with a push notification or a
// Telegram one (ADR-089). Typing in the web chat shows a card instead.
const AUTO_RECORD_CHANNELS = new Set(["telegram", "shortcut"]);

export async function resolveAddTransaction(
  input: Record<string, unknown>,
  channel = "web",
): Promise<ResolvedProposal> {
  const amount = Number(input.amount);
  const date = (input.date as string | undefined) ?? appTodayISO();
  const wallet = (input.wallet as string | undefined) ?? "—";
  const note = deriveFallbackNote(input, input.note as string | undefined);
  const { tagNames, categoryOverrideId } = await resolveTags(input.tags);

  const rule = await lookupRuleFromInput(input, amount);

  // Confident, autoRecord-eligible match → the counterparty-rule exception
  // (ADR-033): create the transaction immediately instead of a normal card.
  // The rule's category/wallet OVERRIDE the message's guessed category and
  // stated account — "transfer to account X" is a payment to whatever the
  // rule says, never a self-transfer. Scoped to channels that notify about it
  // (see AUTO_RECORD_CHANNELS) — on "web" this falls through to the normal
  // editable card below, exactly as if no rule had matched.
  if (
    rule &&
    rule.autoRecord &&
    isConfidentTransaction(amount, date) &&
    AUTO_RECORD_CHANNELS.has(channel)
  ) {
    const result = await autoRecordFromRule({ amount, date, note, rule, channel, tagNames });
    return { params: {}, title: "", fields: [], autoRecorded: result };
  }

  return buildNormalTransactionCard({
    input,
    amount,
    date,
    wallet,
    note,
    hadCounterpartyMatch: rule != null,
    tagNames,
    categoryOverrideId,
  });
}
