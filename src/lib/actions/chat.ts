"use server";

import { db } from "@/lib/db";
import {
  expirePendingWebProposals,
  restoreWebProposals,
} from "@/lib/agent/pending-proposals";

// Event rows (role "event") are the system's own record of what happened —
// they exist for the model's context and the audit trail, not for the chat
// UI, which renders these rows as bubbles. Excluded here so the web chat
// keeps showing only the conversation. See agent/events.ts.
async function getMessages() {
  return db.chatMessage.findMany({
    where: { role: { not: "event" } },
    orderBy: { createdAt: "asc" },
  });
}

/** What the web chat shows on load: the conversation and its cards, waiting or answered (ADR-086). */
export async function getChatHistory() {
  const messages = await getMessages();
  const proposals = await restoreWebProposals(messages[0]?.createdAt);
  return { messages, proposals };
}

export async function saveMessage(
  role: "user" | "assistant" | "event",
  content: string,
  channel?: "web" | "telegram" | "shortcut",
) {
  return db.chatMessage.create({ data: { role, content, channel: channel ?? null } });
}

export async function clearHistory() {
  await expirePendingWebProposals();
  await db.chatMessage.deleteMany({});
}
