// Shared agent-turn + Telegram-delivery helper.
//
// Runs one agent turn on a piece of text, persists it into the shared ChatMessage
// history, and delivers the reply + any proposal cards to the single allowed
// Telegram chat. Both entry points that can trigger an agent turn without a live
// web session — the Telegram webhook and the external ingest endpoint — call this
// so the two channels can never diverge (ADR-028).
//
// Required server-only env var: TELEGRAM_ALLOWED_CHAT_ID (hard allowlist; one
// authorized user — there is only ever one delivery target, so it is resolved
// here rather than threaded through as a parameter).

import type { MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { db } from "@/lib/db";
import { saveMessage } from "@/lib/actions/chat";
import { runAgentTurn } from "@/lib/agent/run-agent-turn";
import { sendMessage, sendChatAction } from "@/lib/telegram/api";
import { toTelegramMessage, toTelegramAutoRecordMessage, toTelegramBatchMessage } from "@/lib/telegram/render";
import { formatCOP } from "@/lib/format";
import { logEvent, isReplayableEventContent, EVENT_ROLE, type ChatRole } from "@/lib/agent/events";
import { buildImageContent, DEFAULT_IMAGE_INSTRUCTION, type ImageInput } from "@/lib/agent/image-input";
import type { AgentTurnResult, AutoRecordedNotice, ProposalDescriptor } from "@/lib/agent/types";

// A turn whose only output is a proposal (no text) must still land in history,
// or the model can't see what it already proposed and re-asks / drifts next
// turn (ADR-027). That used to be done by appending a
// "[Proposed: … — awaiting your approval]" line into the ASSISTANT text —
// which the model then read back as its own words and learned to imitate,
// prose and all, with no tool call behind it. The proposal record is now an
// event row instead (see events.ts): same guarantee, correct authorship.
//
// Exported so the Telegram callback-query path (undo) can persist its own
// agent turn through the identical logic, without duplicating it.
export async function saveAssistantTurn(
  text: string | undefined,
  proposals: (Pick<ProposalDescriptor, "id" | "action" | "title"> &
    Partial<Pick<ProposalDescriptor, "updated" | "params">>)[],
  channel: "web" | "telegram" | "shortcut",
  autoRecorded: AutoRecordedNotice[] = [],
): Promise<void> {
  if (text) {
    await saveMessage("assistant", text, channel);
  }

  for (const proposal of proposals) {
    if (proposal.updated) {
      await logEvent("proposal_edited", { id: proposal.id, appCategoryId: proposal.params?.appCategoryId as string }, channel);
      continue;
    }
    await logEvent(
      "proposal_created",
      { id: proposal.id, action: proposal.action, title: proposal.title },
      channel,
    );
  }

  for (const notice of autoRecorded) {
    await logEvent(
      "auto_recorded",
      { proposal: notice.proposalId, txn: notice.transactionId },
      channel,
    );
  }
}

// Shared by both the plain-text and image entry points: loads the most
// RECENT 20 messages (desc + take), then reverses back to chronological
// order. `asc + take` would instead grab the 20 OLDEST rows, permanently
// blinding the agent to anything recent once the conversation exceeds 20
// messages (ADR-029). History rows are always plain strings — only the
// incoming message (appended by the caller) may carry a content-block array.
async function loadHistory(): Promise<{ role: ChatRole; content: string }[]> {
  const historyRows = (
    await db.chatMessage.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
    })
  ).reverse();

  return historyRows
    // `unbacked_claim` rows quote the model's own phantom prose — kept for the
    // audit trail, never fed back as context (that is the defect, not the fix).
    .filter((m) => m.role !== EVENT_ROLE || isReplayableEventContent(m.content))
    .map((m) => ({
      role: m.role as ChatRole,
      content: m.content,
    }));
}

export async function loadHistoryWithIncoming(
  content: MessageParam["content"],
): Promise<{ role: ChatRole; content: MessageParam["content"] }[]> {
  const history = await loadHistory();
  return [...history, { role: "user" as const, content }];
}

// ─── Auto-record notification (ADR-033) ──────────────────────────────────────
// The tool-use loop only returns proposalId/transactionId (AutoRecordedNotice)
// — it doesn't know about Telegram rendering. This loads the already-approved
// PendingProposal row (created by auto-record-transaction.ts, complete with
// its `editable` category field) and the rule that matched, to build the
// "✅ Recorded…" notification with the reused eopen:/undo: callback formats.

async function sendAutoRecordNotification(chatId: string, notice: AutoRecordedNotice): Promise<void> {
  const proposal = await db.pendingProposal.findUnique({ where: { id: notice.proposalId } });
  if (!proposal) return;

  const params = proposal.params as {
    amount: number;
    appCategoryId: string;
    wallet: string;
    ruleMatchType?: string;
    ruleMatchValue?: string;
  };
  const editable = proposal.editable as { options: { id: string; label: string }[] }[] | null;
  const categoryName =
    editable?.[0]?.options.find((o) => o.id === params.appCategoryId)?.label ?? "?";

  const { text, reply_markup } = toTelegramAutoRecordMessage({
    proposalId: notice.proposalId,
    amountText: formatCOP(params.amount),
    appCategoryName: categoryName,
    wallet: params.wallet,
    ruleMatchType: params.ruleMatchType ?? "?",
    ruleMatchValue: params.ruleMatchValue ?? "?",
  });

  await sendMessage(chatId, text, { reply_markup, parse_mode: "HTML" });
}

// Shared tail for both entry points: persists the combined assistant turn,
// then delivers text/proposal cards/auto-record notices to Telegram exactly
// the same way regardless of whether the turn started from text or an image.
async function deliverResultToTelegram(
  chatId: string,
  channel: "web" | "telegram" | "shortcut",
  result: AgentTurnResult,
): Promise<void> {
  await saveAssistantTurn(result.text, result.proposals, channel, result.autoRecorded ?? []);

  if (result.text) {
    await sendMessage(chatId, result.text);
  }

  for (const proposal of result.proposals) {
    const { text: proposalText, reply_markup } = proposal.batch
      ? toTelegramBatchMessage(proposal)
      : toTelegramMessage(proposal);
    await sendMessage(chatId, proposalText, {
      reply_markup,
      parse_mode: "HTML",
    });
  }

  // result.autoRecorded may be absent on older/mocked results (tests mock
  // runAgentTurn's return shape) — default defensively rather than assume.
  for (const notice of result.autoRecorded ?? []) {
    await sendAutoRecordNotification(chatId, notice);
  }

  await notifyUnbackedClaim(chatId, result.unbackedClaim);
}

// The backstop firing is worth knowing about even when it worked (ADR-051).
//
// Scoped to the RECOVERED case on purpose: an unrecovered claim already sends
// the user "Something went wrong drafting that", so pinging there would just
// double up. The recovered case is the blind spot — the model misbehaved, the
// retry saved it, the card looks completely normal, and the only trace is an
// `unbacked_claim` row nobody is going to query unprompted. That count is what
// says whether the event log actually fixed the behavior or the retry is
// quietly load-bearing.
//
// Not a substitute for the audit query in ADR-051: this only catches failures
// the backstop's regex recognizes. A notification that silently produced
// nothing in new phrasing is caught by checking that every `shortcut` message
// is followed by a proposal_created/auto_recorded event.
async function notifyUnbackedClaim(
  chatId: string,
  unbackedClaim: AgentTurnResult["unbackedClaim"],
): Promise<void> {
  if (!unbackedClaim?.recovered) return;

  await sendMessage(
    chatId,
    "⚠️ The agent reported an action it hadn't actually taken — retrying recorded it properly. Nothing was lost; flagging it so the behaviour stays visible.",
  );
}

/**
 * Runs one agent turn on `text`, sends the reply + proposal cards to the
 * Telegram chat, and persists a coherent assistant turn (incl. proposal
 * summary) to the shared ChatMessage history.
 */
export async function runTurnAndDeliverToTelegram(
  text: string,
  opts?: { channel?: "web" | "telegram" | "shortcut" },
): Promise<void> {
  const chatId = process.env.TELEGRAM_ALLOWED_CHAT_ID as string;
  const channel = opts?.channel ?? "shortcut";

  if (channel === "telegram") {
    await sendChatAction(chatId, "typing");
  }

  // Ingested (shortcut) messages arrive with no visible trace in Telegram —
  // echo the raw text before running the turn so the user can see exactly
  // what's being processed and match it to the reply that follows. Normal
  // Telegram messages are already visible in the chat; don't double-echo.
  if (channel === "shortcut") {
    await sendMessage(chatId, `📥 Processing: ${text}`);
  }

  const history = await loadHistoryWithIncoming(text);
  await saveMessage("user", text, channel);

  // Run agent turn (buffered — no streaming callback). Delivery is always
  // Telegram regardless of entry point, so this is always tagged "telegram".
  //
  // forceInitialToolUse is scoped to "shortcut": that channel only ever
  // carries a machine-forwarded bank notification, which prompt.ts already
  // defines as self-contained and required to produce exactly one card — so
  // a text-only reply is never a valid outcome there, and forcing the first
  // tool call removes the failure mode where the model answers with prose
  // alone (production 2026-09-02: two UBER*RIDES notifications in a row).
  // NOT applied to "telegram", where the user types free-form messages and a
  // question or a plain answer is a legitimate turn.
  const result = await runAgentTurn({
    messages: history,
    context: undefined,
    channel: "telegram",
    forceInitialToolUse: channel === "shortcut",
  });

  await deliverResultToTelegram(chatId, channel, result);
}

/**
 * Image-aware sibling of `runTurnAndDeliverToTelegram()` (Part 1 of the
 * card-screenshot feature — see .scratch/card-screenshot-image-ingestion.md).
 * Used by Telegram photos and /api/ingest images: a photo arrives with no
 * caption text worth persisting verbatim, so a short placeholder is saved to
 * `ChatMessage` instead of the raw image bytes (never store base64 in the
 * DB — `ChatMessage.content` stays a plain `String` column, no schema change).
 * The image content block is attached ONLY to the live incoming message;
 * history rows loaded from the DB are always plain strings.
 */
export async function runImageTurnAndDeliverToTelegram(
  image: ImageInput,
  opts?: { channel?: "telegram" | "shortcut"; instruction?: string },
): Promise<void> {
  const chatId = process.env.TELEGRAM_ALLOWED_CHAT_ID as string;
  const channel = opts?.channel ?? "telegram";
  const instruction = opts?.instruction ?? DEFAULT_IMAGE_INSTRUCTION;

  await sendMessage(chatId, "📸 Reading the screenshot…");

  const history = await loadHistory();
  // Placeholder text for shared history — never persist raw image bytes.
  await saveMessage("user", "📸 [card photo received]", channel);

  const incomingMessage: { role: "user"; content: MessageParam["content"] } = {
    role: "user",
    content: buildImageContent(image, instruction),
  };

  // A screenshot is machine input like a forwarded notification: prompt.ts
  // defines it as producing a card in this turn, never a "Shall I draft
  // these?" question (production 2026-11-27 and 2026-12-10, where the prompt
  // rule alone did not stop it). Force the tool call.
  const result = await runAgentTurn({
    messages: [...history, incomingMessage],
    context: undefined,
    channel: "telegram",
    forceInitialToolUse: true,
  });

  await deliverResultToTelegram(chatId, channel, result);
}
