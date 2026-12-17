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
import { getHistoricalCategoryId } from "@/lib/queries/category-history";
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
 * Build the editable shortlist: the resolved guess first, then a few more
 * categories (alphabetically, since getCategories() is already name-sorted —
 * simplest heuristic that doesn't need extra usage-tracking for v1), then the
 * synthetic "Other…" option always last.
 *
 * Exported for reuse by proposals/transactions-batch.ts (ADR-034) — the
 * batch's per-item `categoryOptions` shortlist reuses this exact heuristic.
 */
export function buildCategoryShortlist(
  categories: CategoryOption[],
  guess: CategoryOption,
): EditableOption[] {
  const rest = categories.filter((c) => c.id !== guess.id).slice(0, SHORTLIST_SIZE - 1);
  const options = [guess, ...rest].map((c) => ({ id: c.id, label: c.name }));
  return [...options, OTHER_OPTION];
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
async function resolveTags(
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
 * Looks up a CounterpartyRule from whichever extraction fields the model
 * populated on this turn (counterpartyAccount/Merchant/Sender + direction).
 * Returns null immediately if no candidate field is present at all — the
 * common case for a typed-in-chat transaction with no bank-message
 * counterparty to extract.
 *
 * A counterpartyAccount value with no digits at all (see
 * looksLikeRealAccountNumber) is reclassified as a merchant candidate
 * instead of dropped or matched as-is — otherwise a name-only "account"
 * (a named-recipient transfer with no real account number) could never
 * match ANY rule, ACCOUNT-typed or otherwise.
 */
async function lookupRuleFromInput(input: Record<string, unknown>, amount: number) {
  const rawAccount = input.counterpartyAccount as string | undefined;
  const account = rawAccount && looksLikeRealAccountNumber(rawAccount) ? rawAccount : undefined;
  const merchant =
    (input.counterpartyMerchant as string | undefined) ??
    (rawAccount && !looksLikeRealAccountNumber(rawAccount) ? rawAccount : undefined);
  const sender = input.counterpartySender as string | undefined;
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
  const { input, amount, date, wallet, note, hadCounterpartyMatch, tagNames, categoryOverrideId } = args;
  const appCategoryName = input.appCategoryName as string | undefined;

  const categories = await getCategories();
  if (categories.length === 0) {
    return blockingProposal(
      "Add transaction",
      "No categories exist yet. Ask the user to create at least one AppCategory in Settings before adding transactions.",
      input,
    );
  }
  // A matched tag's default category takes priority over the model's own
  // free-text guess (a real, user-configured mapping beats an LLM guess) —
  // but never over an explicit CounterpartyRule match, which short-circuits
  // into auto-record before this function is ever called. A guess that names
  // no real category falls back to the counterparty's history.
  const guess =
    (categoryOverrideId && categories.find((c) => c.id === categoryOverrideId)) ||
    findCategoryByName(categories, appCategoryName) ||
    (await resolveFallbackCategory(categories, historyCounterparty(input, note)));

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

  const editable: EditableOption[] = buildCategoryShortlist(categories, guess);

  return buildResolvedProposal(params, title, fields, [
    {
      field: "appCategoryId",
      label: "Category",
      selectedId: guess.id,
      options: editable,
    },
  ]);
}

// Channels whose reply/notification actually reaches Telegram — auto-record
// is scoped to these (Daniel's explicit decision, reconcile pass). The web
// chat channel has no rendering at all for an auto-recorded transaction (no
// NDJSON event, no card UI) — building that is an explicit, separate
// follow-up. `runAgentTurn`'s channel is normalized to "telegram" for BOTH
// the live Telegram webhook AND the /api/ingest "shortcut" entry point
// (see deliver-to-telegram.ts, which always calls runAgentTurn with
// `channel: "telegram"` regardless of its own opts.channel) — so gating on
// "telegram" here already covers both real delivery paths; "web" is the only
// other value this function ever receives.
const AUTO_RECORD_CHANNELS = new Set(["telegram"]);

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
  // rule says, never a self-transfer. Scoped to channels that actually
  // deliver to Telegram (see AUTO_RECORD_CHANNELS) — on "web" this falls
  // through to the normal editable card below, exactly as if no rule had
  // matched, since the web chat UI has no rendering for an auto-recorded
  // notice yet.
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
