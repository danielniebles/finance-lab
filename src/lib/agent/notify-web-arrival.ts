// Tells the user what an ingested message left in the web Advisor (ADR-089):
// a push notification, or a short Telegram message when no device got one.

import { db } from "@/lib/db";
import { sendPush, type PushNotice } from "@/lib/push";
import { sendMessage } from "@/lib/telegram/api";
import type { AgentTurnResult } from "./types";

const ADVISOR_URL = "/chat";
const MAX_REPLY_LENGTH = 160;

function shorten(text: string): string {
  return text.length > MAX_REPLY_LENGTH ? `${text.slice(0, MAX_REPLY_LENGTH - 1)}…` : text;
}

/** What the notice says: cards to approve first, then what a rule recorded, else the reply. */
export function buildArrivalNotice(
  result: Pick<AgentTurnResult, "text" | "proposals">,
  recordedTitles: string[],
): PushNotice {
  const cards = result.proposals.map((proposal) => proposal.title);
  const recorded = recordedTitles.map((title) => `Recorded by your rule: ${title}`);
  const lines = [...cards, ...recorded];
  if (lines.length === 0) {
    const reply = (result.text ?? "").replace(/[*_`#]/g, "").trim();
    return { title: "Advisor", body: shorten(reply || "There is a new message."), url: ADVISOR_URL };
  }
  const title = cards.length > 0 ? "Waiting for your approval" : "Recorded automatically";
  return { title, body: lines.join("\n"), url: ADVISOR_URL };
}

async function getRecordedTitles(result: AgentTurnResult): Promise<string[]> {
  const ids = (result.autoRecorded ?? []).map((notice) => notice.proposalId);
  if (ids.length === 0) return [];
  const rows = await db.pendingProposal.findMany({ where: { id: { in: ids } }, select: { title: true } });
  return rows.map((row) => row.title);
}

export async function notifyWebArrival(result: AgentTurnResult): Promise<void> {
  const notice = buildArrivalNotice(result, await getRecordedTitles(result));
  if ((await sendPush(notice)) > 0) return;

  const chatId = process.env.TELEGRAM_ALLOWED_CHAT_ID;
  if (chatId) await sendMessage(chatId, `🔔 ${notice.title}\n${notice.body}\n\nOpen the Advisor in the app.`);
}
