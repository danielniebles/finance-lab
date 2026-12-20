// Keeps the open chat in step with what arrives from outside it (ADR-087): a
// Shortcut or Telegram message, its reply and its cards.

import { useEffect, type Dispatch, type SetStateAction } from "react";
import { getChatHistory } from "@/lib/actions/chat";
import { placeProposalsInHistory } from "@/lib/chat-history";
import type { RestoredProposal } from "@/lib/agent/pending-proposals";
import type { ChatItem, Message, ProposalEvent } from "./chat-provider";

const REPLY_POLL_MS = 4_000;
const REPLY_WAIT_MS = 2 * 60_000;

type StoredMessage = Message & { channel?: string | null };

function toProposalEvent(proposal: RestoredProposal): ProposalEvent & { createdAt: Date } {
  return {
    id: proposal.id,
    type: "proposal",
    action: proposal.action,
    params: proposal.params,
    label: proposal.title,
    fields: proposal.fields,
    proposalId: proposal.id,
    status: proposal.status,
    editable: proposal.editable,
    batch: proposal.batch,
    createdAt: proposal.createdAt,
  };
}

const isFromOutside = (message: StoredMessage) =>
  message.channel === "shortcut" || message.channel === "telegram";

/**
 * Adds what came from outside and isn't on screen yet. The chat's own messages
 * are skipped: they are already shown, under ids the database doesn't know.
 * Returns the same array when there is nothing to add.
 */
export function appendArrivals(
  items: ChatItem[],
  messages: StoredMessage[],
  proposals: RestoredProposal[],
): ChatItem[] {
  const shown = new Set(
    items.map((item) => ("type" in item ? (item.proposalId ?? item.id) : item.id)),
  );
  const newMessages = messages.filter((m) => isFromOutside(m) && !shown.has(m.id));
  const newCards = proposals.filter((p) => !shown.has(p.id)).map(toProposalEvent);
  if (newMessages.length === 0 && newCards.length === 0) return items;
  return [...items, ...placeProposalsInHistory<Message, ProposalEvent & { createdAt: Date }>(newMessages, newCards)];
}

/**
 * Brings to the cards on screen the answers given somewhere else (another
 * device). A stored "pending" never wins: it may have been read just before
 * the answer given here. Returns the same array when nothing changed.
 */
export function applyStoredAnswers(items: ChatItem[], proposals: RestoredProposal[]): ChatItem[] {
  const answers = new Map(
    proposals.filter((p) => p.status !== "pending").map((p) => [p.id, p.status]),
  );
  const storedStatus = (item: ChatItem) =>
    "type" in item ? answers.get(item.proposalId ?? "") : undefined;
  const isStale = (item: ChatItem) =>
    "type" in item && storedStatus(item) !== undefined && storedStatus(item) !== item.status;
  if (!items.some(isStale)) return items;
  return items.map((item) =>
    isStale(item) ? { ...(item as ProposalEvent), status: storedStatus(item)! } : item,
  );
}

/** Whether the last message came from outside and its turn is still running. */
export function isAwaitingReply(
  messages: StoredMessage[],
  proposals: Pick<RestoredProposal, "createdAt">[],
  now = new Date(),
): boolean {
  const last = messages.at(-1);
  if (!last || last.role !== "user" || !isFromOutside(last)) return false;
  const hasCard = proposals.some((p) => p.createdAt > last.createdAt);
  return !hasCard && now.getTime() - last.createdAt.getTime() < REPLY_WAIT_MS;
}

/** Loads the chat, then looks for arrivals each time the app comes back to the front. */
export function useChatSync(
  setMessages: Dispatch<SetStateAction<Message[]>>,
  setItems: Dispatch<SetStateAction<ChatItem[]>>,
) {
  useEffect(() => {
    let isStopped = false;
    let isLoaded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function sync() {
      clearTimeout(timer);
      // Offline or signed out: keep what's on screen, the next return tries again.
      const history = await getChatHistory().catch(() => null);
      if (isStopped || !history) return;

      const messages = history.messages as StoredMessage[];
      const { proposals } = history;
      if (isLoaded) {
        setItems((prev) => appendArrivals(applyStoredAnswers(prev, proposals), messages, proposals));
      } else {
        isLoaded = true;
        setMessages(messages);
        setItems(placeProposalsInHistory(messages, proposals.map(toProposalEvent)));
      }
      if (isAwaitingReply(messages, proposals)) {
        clearTimeout(timer);
        timer = setTimeout(sync, REPLY_POLL_MS);
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void sync();
    };

    void sync();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      isStopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [setMessages, setItems]);
}
