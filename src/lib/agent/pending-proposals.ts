// Web cards after a reload (ADR-086): which rows come back, how a stored row
// turns back into a card, and how the unanswered ones stop being pending.
// Only cards shown in the web chat: its own and the ones ingested for it
// ("shortcut"). A Telegram card keeps its own buttons in that chat.

import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma";
import { buildFallbackFields } from "./formatting";
import type {
  BatchDescriptor,
  EditableField,
  ProposalDescriptor,
  ProposalField,
  ProposalStatus,
} from "./types";

/** A card nobody answered in this many days expires instead of coming back. */
export const WEB_PROPOSAL_TTL_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

const WEB_CHANNELS = { channel: { in: ["web", "shortcut"] } };
const PENDING_WEB = { ...WEB_CHANNELS, status: "pending" };

export type RestoredProposal = ProposalDescriptor & { status: ProposalStatus; createdAt: Date };

type StoredProposal = {
  id: string;
  action: string;
  params: unknown;
  title: string;
  status: string;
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
    status: row.status as ProposalStatus,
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

/**
 * The cards the web chat shows, oldest first: every one still waiting (after
 * expiring those past their time) and, from `historyStart` on, the answered
 * ones with their outcome. `historyStart` is the oldest message shown: cards
 * from a cleared conversation stay out. Auto-records store no `fields` and
 * stay out too; their reply already says they were recorded.
 */
export async function restoreWebProposals(
  historyStart: Date | undefined,
  now = new Date(),
): Promise<RestoredProposal[]> {
  const cutoff = new Date(now.getTime() - WEB_PROPOSAL_TTL_DAYS * DAY_MS);
  await db.pendingProposal.updateMany({
    where: { ...PENDING_WEB, createdAt: { lt: cutoff } },
    data: { status: "expired", resolvedAt: now },
  });
  const answered = {
    ...WEB_CHANNELS,
    status: { not: "pending" },
    createdAt: { gte: historyStart },
    fields: { not: Prisma.DbNull },
  };
  const rows = await db.pendingProposal.findMany({
    where: historyStart ? { OR: [PENDING_WEB, answered] } : PENDING_WEB,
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
