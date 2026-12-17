"use server";

import { db } from "@/lib/db";
import { BudgetType, type SpendingBlock } from "@/generated/prisma";
import { DEFAULT_BLOCK, parseBlock } from "@/lib/spending-blocks";
import { revalidatePath } from "next/cache";
import { CATEGORY_ICON_KEYS, CATEGORY_COLOR_KEYS } from "@/lib/category-keys";
import { categoryDeleteBlocker } from "@/lib/settings-forms";

const CATEGORIES_PATH = "/settings/categories";

// The block is validated against the enum here: the dialog sends a string.
export async function createAppCategory(data: { name: string; block?: SpendingBlock }) {
  await db.appCategory.create({ data: { name: data.name, block: parseBlock(data.block) ?? DEFAULT_BLOCK } });
  revalidatePath(CATEGORIES_PATH);
  revalidatePath("/expenses");
}

export async function updateAppCategory(id: string, data: { name: string; block?: SpendingBlock }) {
  const block = parseBlock(data.block);
  await db.appCategory.update({ where: { id }, data: { name: data.name, ...(block ? { block } : {}) } });
  revalidatePath(CATEGORIES_PATH);
  revalidatePath("/expenses");
}

// Closed key lists for AppCategory.icon/color (Category icon & color picker).
// Sourced from src/lib/category-keys.ts — the single, zero-dependency source
// of truth shared with category-style.ts (Frontend's resolver) — so this
// action layer stays in compiler-enforced sync with the picker's registries
// without importing that presentational module (icon components/Tailwind
// class strings). Both lists are validated server-side because this is a
// Server Action, callable directly regardless of what the picker UI renders.

function assertValidCategoryIcon(icon: string | null | undefined) {
  if (icon == null) return;
  if (!(CATEGORY_ICON_KEYS as readonly string[]).includes(icon)) {
    throw new Error(`Invalid category icon key: "${icon}"`);
  }
}

function assertValidCategoryColor(color: string | null | undefined) {
  if (color == null) return;
  if (!(CATEGORY_COLOR_KEYS as readonly string[]).includes(color)) {
    throw new Error(`Invalid category color key: "${color}"`);
  }
}

// Kept separate from updateAppCategory (name-edit) per the design spec's
// Dialog-vs-inline split: the picker's Save action always writes both fields
// together (each independently nullable — null resets that field to auto).
export async function updateAppCategoryStyle(
  id: string,
  data: { icon?: string | null; color?: string | null },
) {
  assertValidCategoryIcon(data.icon);
  assertValidCategoryColor(data.color);
  await db.appCategory.update({ where: { id }, data });
  revalidatePath(CATEGORIES_PATH);
  revalidatePath("/expenses");
}

/**
 * Budget items go with the category (cascade) and tags just lose their
 * default. Transactions, rules, mappings and recurring expenses don't: while
 * any point at it the database refuses, so this checks first and says what's
 * in the way. Returns `{ error }` instead of throwing, because thrown
 * messages are hidden from the client in production.
 */
export async function deleteAppCategory(id: string): Promise<{ error?: string }> {
  const [transactions, rules, mappings, recurring] = await Promise.all([
    db.transaction.count({ where: { appCategoryId: id } }),
    db.counterpartyRule.count({ where: { appCategoryId: id } }),
    db.categoryMapping.count({ where: { appCategoryId: id } }),
    db.recurringExpense.count({ where: { appCategoryId: id } }),
  ]);
  const blocker = categoryDeleteBlocker({ transactions, rules, mappings, recurring });
  if (blocker) return { error: blocker };
  await db.appCategory.delete({ where: { id } });
  revalidatePath(CATEGORIES_PATH);
  return {};
}

export async function createBudgetItem(
  appCategoryId: string,
  data: { name: string; amount: number; budgetType: BudgetType; isBill: boolean }
) {
  await db.budgetItem.create({ data: { appCategoryId, ...data } });
  revalidatePath(CATEGORIES_PATH);
  revalidatePath("/expenses");
}

export async function updateBudgetItem(
  id: string,
  data: { name: string; amount: number; budgetType: BudgetType; isBill: boolean }
) {
  await db.budgetItem.update({ where: { id }, data });
  revalidatePath(CATEGORIES_PATH);
  revalidatePath("/expenses");
}

export async function deleteBudgetItem(id: string) {
  await db.budgetItem.delete({ where: { id } });
  revalidatePath(CATEGORIES_PATH);
  revalidatePath("/expenses");
}

export async function saveCategoryMapping(
  moneyLoverCategoryId: string,
  appCategoryId: string
) {
  await db.categoryMapping.upsert({
    where: { moneyLoverCategoryId },
    update: { appCategoryId },
    create: { moneyLoverCategoryId, appCategoryId },
  });
  revalidatePath("/settings/mappings");
  revalidatePath("/expenses");
}

export async function deleteCategoryMapping(moneyLoverCategoryId: string) {
  await db.categoryMapping.deleteMany({ where: { moneyLoverCategoryId } });
  revalidatePath("/settings/mappings");
}
