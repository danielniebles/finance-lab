// Runs an ingested message for the web Advisor (ADR-087): same turn as the
// Telegram delivery, but the reply and cards are only stored. The web chat
// picks them up when it loads or comes back to the front, and a notice says so.

import { saveMessage } from "@/lib/actions/chat";
import { loadHistoryWithIncoming, saveAssistantTurn } from "@/lib/agent/deliver-to-telegram";
import { buildImageContent, imagePlaceholder, type ImageInput } from "@/lib/agent/image-input";
import { notifyWebArrival } from "@/lib/agent/notify-web-arrival";
import { runAgentTurn } from "@/lib/agent/run-agent-turn";

export async function runTurnForWeb(input: { text?: string; image?: ImageInput }): Promise<void> {
  const { text = "", image } = input;

  const history = await loadHistoryWithIncoming(image ? buildImageContent(image, text) : text);
  await saveMessage("user", image ? imagePlaceholder(text) : text, "shortcut");

  // "shortcut" cards come back in the chat like the web's own (ADR-086), and a
  // counterparty rule may record on its own, since a notice follows (ADR-089).
  const result = await runAgentTurn({
    messages: history,
    channel: "shortcut",
    forceInitialToolUse: true,
  });

  await saveAssistantTurn(result.text, result.proposals, "shortcut", result.autoRecorded ?? []);
  await notifyWebArrival(result);
}
