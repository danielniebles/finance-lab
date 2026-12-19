// Puts restored proposal cards back in their place in the conversation (ADR-086).

type HistoryMessage = { role: string; createdAt: Date };

/**
 * A card's row is written before its turn's reply is saved, but the chat shows
 * the reply first. So a card goes right after the reply that follows it, or,
 * when its turn had no text, before the next question.
 *
 * Both lists must be oldest first.
 */
export function placeProposalsInHistory<M extends HistoryMessage, P extends { createdAt: Date }>(
  messages: M[],
  proposals: P[],
): (M | P)[] {
  const placed: (M | P)[] = [];
  const waiting = [...proposals];
  const placeOlderThan = (message: M) => {
    while (waiting.length > 0 && waiting[0].createdAt < message.createdAt) {
      placed.push(waiting.shift()!);
    }
  };

  for (const message of messages) {
    const isReply = message.role === "assistant";
    if (!isReply) placeOlderThan(message);
    placed.push(message);
    if (isReply) placeOlderThan(message);
  }
  return [...placed, ...waiting];
}
