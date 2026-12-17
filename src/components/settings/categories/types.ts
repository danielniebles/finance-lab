import type { BudgetType, SpendingBlock } from "@/generated/prisma";

export type BudgetItemData = {
  id: string;
  name: string;
  amount: number;
  budgetType: BudgetType;
  /** Paid once a month — listed in Pay bills (ADR-052). */
  isBill: boolean;
};

/** A category as the Settings page loads it (findMany with budget items + mapping count). */
export type SettingsCategory = {
  id: string;
  name: string;
  /** Style overrides; null = derived from the name (category-style.ts). */
  icon: string | null;
  color: string | null;
  /** Spending block (ADR-082); null = not sorted yet. */
  block: SpendingBlock | null;
  budgetItems: BudgetItemData[];
  _count: { mappings: number };
};
