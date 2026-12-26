// set_card_category (ADR-090, ADR-097): the user names a category or a #tag
// in chat for a transaction card that is already up — after picking "Other…", or just
// "that one is Going Out". The existing card changes in place, so the chat
// never holds two cards for one purchase that could both be approved.

import { db } from "@/lib/db";
import { getCategories } from "@/lib/queries/expenses";
import { getTags } from "@/lib/queries/tags";
import { applyProposalEdit } from "./apply-proposal-edit";
import { findCategoryByName, resolveTags } from "./proposals/transactions";
import type { EditableField, EditableOption, ProposalDescriptor, ProposalField } from "./types";

export const SET_CARD_CATEGORY_TOOL = "set_card_category";

const CATEGORY_FIELD = "appCategoryId";
const OTHER_OPTION_ID = "__other__";

export type SetCardCategoryResult =
  | { ok: true; descriptor: ProposalDescriptor; categoryName: string; tagNames: string[] }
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

type Choice = { category?: EditableOption; tagNames: string[] };

/** What the user named: a tag's default category wins over a category name, as when drafting. */
async function resolveChoice(input: Record<string, unknown>): Promise<Choice | { message: string }> {
  const [categories, tags, { tagNames, categoryOverrideId }] = await Promise.all([
    getCategories(),
    getTags(),
    resolveTags(input.tags),
  ]);
  const category =
    categories.find((c) => c.id === categoryOverrideId) ??
    findCategoryByName(categories, input.appCategoryName as string | undefined);
  if (category) return { category: { id: category.id, label: category.name }, tagNames };

  // A known tag with no default category still goes on the card, which keeps its category.
  const isKnown = (name: string) => tags.some((tag) => tag.name === name);
  if (!input.appCategoryName && tagNames.length > 0 && tagNames.every(isKnown)) return { tagNames };

  return {
    message:
      "Nothing changed: no category or tag has that name. If it is an obvious typo of one below, call again with the right name; otherwise ask the user which one. " +
      `Categories: ${categories.map((c) => c.name).join(", ")}. Tags: ${tags.map((t) => `#${t.name}`).join(" ")}.`,
  };
}

/** The card's lines with its tags, replacing the line when it already had one. */
function withTagsField(fields: ProposalField[], tagNames: string[]): ProposalField[] {
  const others = fields.filter((field) => field.label !== "Tags");
  return [...others, { label: "Tags", value: tagNames.map((name) => `#${name}`).join(" ") }];
}

type Card = NonNullable<Awaited<ReturnType<typeof findTargetCard>>>;

/** Saves the category's option and the new tags on the card, before the category itself is picked. */
async function prepareCard(card: Card, editable: EditableField[], option: EditableOption, newTags: string[]) {
  const withOption = withCategoryOption(editable, option) as unknown as Record<string, string>;
  if (newTags.length === 0) {
    await db.pendingProposal.update({ where: { id: card.id }, data: { editable: withOption } });
    return;
  }
  const params = card.params as Record<string, unknown>;
  const tagNames = [...new Set([...((params.tagNames as string[] | undefined) ?? []), ...newTags])];
  const fields = card.fields as ProposalField[] | null;
  await db.pendingProposal.update({
    where: { id: card.id },
    data: {
      editable: withOption,
      params: { ...params, tagNames } as Record<string, string[]>,
      ...(fields ? { fields: withTagsField(fields, tagNames) } : {}),
    },
  });
}

export async function setCardCategory(input: Record<string, unknown>): Promise<SetCardCategoryResult> {
  const choice = await resolveChoice(input);
  if ("message" in choice) return { ok: false, message: choice.message };

  const card = await findTargetCard(input.proposalId as string | undefined);
  if (!card) {
    return { ok: false, message: "There is no transaction card waiting for an answer. Ask the user which transaction they mean." };
  }
  const editable = (card.editable as unknown as EditableField[] | null) ?? [];
  const categoryField = editable.find((field) => field.field === CATEGORY_FIELD);
  if (!categoryField) {
    return { ok: false, message: "That card has no category to change." };
  }

  // Its transaction already exists: tags added to the card would never reach it.
  if (choice.tagNames.length > 0 && card.status !== "pending") {
    return { ok: false, message: `That card is already ${card.status}, so its tags can't change from here. Tell the user to edit the transaction in Expenses.` };
  }
  const option = choice.category ?? categoryField.options.find((o) => o.id === categoryField.selectedId);
  if (!option) {
    return { ok: false, message: "That card has no category yet. Ask the user which one." };
  }

  await prepareCard(card, editable, option, choice.tagNames);
  const result = await applyProposalEdit(card.id, CATEGORY_FIELD, option.id);
  if (!result.ok || !result.descriptor) {
    return { ok: false, message: result.message ?? "Could not change the card." };
  }
  return { ok: true, descriptor: result.descriptor, categoryName: option.label, tagNames: choice.tagNames };
}
