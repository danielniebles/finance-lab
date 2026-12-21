// set_card_category (ADR-090): the user names a category in chat for a
// transaction card that is already up — after picking "Other…", or just
// "that one is Going Out". The existing card changes in place, so the chat
// never holds two cards for one purchase that could both be approved.

import { db } from "@/lib/db";
import { getCategories } from "@/lib/queries/expenses";
import { applyProposalEdit } from "./apply-proposal-edit";
import { findCategoryByName } from "./proposals/transactions";
import type { EditableField, EditableOption, ProposalDescriptor } from "./types";

export const SET_CARD_CATEGORY_TOOL = "set_card_category";

const CATEGORY_FIELD = "appCategoryId";
const OTHER_OPTION_ID = "__other__";

export type SetCardCategoryResult =
  | { ok: true; descriptor: ProposalDescriptor; categoryName: string }
  | { ok: false; message: string };

/** The card to change: the one named, else the newest transaction card still waiting for an answer. */
async function findTargetCard(proposalId: string | undefined) {
  if (proposalId) return db.pendingProposal.findUnique({ where: { id: proposalId } });
  return db.pendingProposal.findFirst({
    where: { action: "propose_add_transaction", status: "pending" },
    orderBy: { createdAt: "desc" },
  });
}

/** The shortlist with this category in it, placed before "Other…" when it was missing. */
export function withCategoryOption(editable: EditableField[], option: EditableOption): EditableField[] {
  return editable.map((field) => {
    if (field.field !== CATEGORY_FIELD || field.options.some((o) => o.id === option.id)) return field;
    const options = field.options.filter((o) => o.id !== OTHER_OPTION_ID);
    const other = field.options.filter((o) => o.id === OTHER_OPTION_ID);
    return { ...field, options: [...options, option, ...other] };
  });
}

export async function setCardCategory(input: Record<string, unknown>): Promise<SetCardCategoryResult> {
  const categories = await getCategories();
  const category = findCategoryByName(categories, input.appCategoryName as string | undefined);
  if (!category) {
    const names = categories.map((c) => c.name).join(", ");
    return { ok: false, message: `No category matches that name. Ask the user which one; the categories are: ${names}.` };
  }

  const card = await findTargetCard(input.proposalId as string | undefined);
  if (!card) {
    return { ok: false, message: "There is no transaction card waiting for an answer. Ask the user which transaction they mean." };
  }
  const editable = (card.editable as unknown as EditableField[] | null) ?? [];
  const categoryField = editable.find((field) => field.field === CATEGORY_FIELD);
  if (!categoryField) {
    return { ok: false, message: "That card has no category to change." };
  }

  if (!categoryField.options.some((o) => o.id === category.id)) {
    const withOption = withCategoryOption(editable, { id: category.id, label: category.name });
    await db.pendingProposal.update({
      where: { id: card.id },
      data: { editable: withOption as unknown as Record<string, string> },
    });
  }

  const result = await applyProposalEdit(card.id, CATEGORY_FIELD, category.id);
  if (!result.ok || !result.descriptor) {
    return { ok: false, message: result.message ?? "Could not change the card." };
  }
  return { ok: true, descriptor: result.descriptor, categoryName: category.name };
}
