// Pending web cards after a reload (ADR-086): which rows come back, how a
// stored row turns back into a card, and how the rest stop being pending.
// Only cards shown in the web chat: its own and the ones ingested for it
// ("shortcut"). A Telegram card keeps its own buttons in that chat.

import { db } from "@/lib/db";
import { buildFallbackFields } from "./formatting";
import type { BatchDescriptor, EditableField, ProposalDescriptor, ProposalField } from "./types";

/** A card nobody answered in this many days expires instead of coming back. */
export const WEB_PROPOSAL_TTL_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

const PENDING_WEB = { channel: { in: ["web", "shortcut"] }, status: "pending" };

export type RestoredProposal = ProposalDescriptor & { createdAt: Date };

type StoredProposal = {
  id: string;
  action: string;
  params: unknown;
  title: string;
  fields: unknown;
  editable: unknown;
  createdAt: Date;
};

/** Rebuilds the card a stored row was shown as. Rows without stored `fields` show the readable part of their params. */
export function toRestoredProposal(row: StoredProposal): RestoredProposal {
  const params = row.params as Record<string, unknown>;
  const batch = params.batch as BatchDescriptor | undefined;
  const editable = row.editable as EditableField[] | null;
  return {
    id: row.id,
    action: row.action,
    params,
    title: row.title,
    fields: (row.fields as ProposalField[] | null) ?? buildFallbackFields(params),
    reasoning: "",
    choices: [
      { id: "approve", label: "Approve", style: "primary" },
      { id: "dismiss", label: "Dismiss" },
    ],
    ...(editable ? { editable } : {}),
    ...(batch ? { batch } : {}),
    createdAt: row.createdAt,
  };
}

/** Expires the web cards past their time, then returns the ones still waiting, oldest first. */
export async function restorePendingWebProposals(now = new Date()): Promise<RestoredProposal[]> {
  const cutoff = new Date(now.getTime() - WEB_PROPOSAL_TTL_DAYS * DAY_MS);
  await db.pendingProposal.updateMany({
    where: { ...PENDING_WEB, createdAt: { lt: cutoff } },
    data: { status: "expired", resolvedAt: now },
  });
  const rows = await db.pendingProposal.findMany({
    where: PENDING_WEB,
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toRestoredProposal);
}

/** Clearing the chat takes its unanswered cards with it. */
export async function expirePendingWebProposals(now = new Date()): Promise<void> {
  await db.pendingProposal.updateMany({
    where: PENDING_WEB,
    data: { status: "expired", resolvedAt: now },
  });
}
