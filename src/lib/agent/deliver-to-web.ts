// Runs an ingested message for the web Advisor (ADR-087): same turn as the
// Telegram delivery, but the reply and cards are only stored. The web chat
// picks them up when it loads or comes back to the front.

import { saveMessage } from "@/lib/actions/chat";
import { loadHistoryWithIncoming, saveAssistantTurn } from "@/lib/agent/deliver-to-telegram";
import { buildImageContent, imagePlaceholder, type ImageInput } from "@/lib/agent/image-input";
import { runAgentTurn } from "@/lib/agent/run-agent-turn";

export async function runTurnForWeb(input: { text?: string; image?: ImageInput }): Promise<void> {
  const { text = "", image } = input;

  const history = await loadHistoryWithIncoming(image ? buildImageContent(image, text) : text);
  await saveMessage("user", image ? imagePlaceholder(text) : text, "shortcut");

  // "web" makes the cards restorable in the chat (ADR-086). It also keeps a
  // counterparty rule from recording on its own: the web has no notice for it,
  // so the purchase arrives as a card instead.
  const result = await runAgentTurn({
    messages: history,
    channel: "web",
    forceInitialToolUse: true,
  });

  await saveAssistantTurn(result.text, result.proposals, "shortcut", result.autoRecorded ?? []);
}
