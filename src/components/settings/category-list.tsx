"use client";

import { useState } from "react";
import { ChevronDownIcon, AddIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { Money, SegmentedControl, StatusChip } from "@/components/ds";
import { resolveEffectiveCategoryStyle } from "@/lib/category-style";
import { BLOCK_META, BLOCK_ORDER, groupByBlock, groupLabel, type BlockGroup, type GroupKey, type SpendingBlock } from "@/lib/spending-blocks";
import type { Tone } from "@/lib/status";
import { cn } from "@/lib/utils";
import { BudgetItemDialog } from "./categories/budget-item-dialog";
import { CategoryDialog } from "./categories/category-dialog";
import { CategoryStyleDialog } from "./categories/category-style-dialog";
import type { BudgetItemData, SettingsCategory } from "./categories/types";

// A budget item's own kind (Fixed / Variable), shown inside the expanded row.
// The category itself is listed under its block instead (ADR-082).
const TYPE_CHIP: Record<"FIXED" | "VARIABLE", { tone: Tone; label: string }> = {
  FIXED: { tone: "info", label: "Fixed" },
  VARIABLE: { tone: "neutral", label: "Variable" },
};

function TypeChip({ type }: { type: "FIXED" | "VARIABLE" }) {
  return <StatusChip tone={TYPE_CHIP[type].tone}>{TYPE_CHIP[type].label}</StatusChip>;
}

const total = (items: BudgetItemData[]) => items.reduce((s, i) => s + i.amount, 0);

// Opens the icon & colour dialog. Shows the category's effective style, the
// same tile its transactions get on the ledger.
function CategorySwatchButton({ cat, onClick }: { cat: SettingsCategory; onClick: () => void }) {
  const { icon: CategoryIcon, iconWrap } = resolveEffectiveCategoryStyle(cat.name, cat.icon, cat.color);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={`Customize icon and color for ${cat.name}`}
      className={cn(
        "relative z-10 flex size-9 shrink-0 items-center justify-center rounded-full transition-colors hover:ring-2 hover:ring-ring/40",
        "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        iconWrap,
      )}
    >
      <CategoryIcon className="size-5.5" />
    </button>
  );
}

// Budget item rows: chevron gap | name (+ type on phones) | type | amount.
const ITEM_GRID = "grid grid-cols-[2rem_1fr_auto] items-center gap-x-3 px-3 py-2.5 sm:grid-cols-[2rem_1fr_6rem_9rem] sm:px-4";
// Category rows: chevron | swatch + name | amount (+ Choose block when unsorted).
const CATEGORY_GRID = "grid grid-cols-[2rem_1fr_auto] items-center gap-x-3 px-3 py-2 sm:px-4";

function BudgetItemRow({ item, onOpen }: { item: BudgetItemData; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(ITEM_GRID, "w-full text-left transition-colors hover:bg-muted/40")}>
        <span />
        <span className="flex min-w-0 flex-col pl-3 sm:pl-12">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm">{item.name}</span>
            {item.isBill && <StatusChip tone="neutral">Bill</StatusChip>}
          </span>
          <span className="text-xs text-muted-foreground sm:hidden">{TYPE_CHIP[item.budgetType].label}</span>
        </span>
        <span className="hidden sm:block">
          <TypeChip type={item.budgetType} />
        </span>
        <Money value={item.amount} className="text-right text-sm text-muted-foreground" />
      </button>
    </li>
  );
}

function BudgetPanel({ cat }: { cat: SettingsCategory }) {
  const [dialog, setDialog] = useState<{ item?: BudgetItemData } | null>(null);
  return (
    <div className="border-t border-border/40 bg-muted/20">
      {cat.budgetItems.length === 0 ? (
        <p className="py-2.5 pr-4 pl-[3.5rem] text-xs text-muted-foreground sm:pl-[7.25rem]">No budget items yet.</p>
      ) : (
        <ul className="divide-y divide-border/30">
          {cat.budgetItems.map((item) => (
            <BudgetItemRow key={item.id} item={item} onOpen={() => setDialog({ item })} />
          ))}
        </ul>
      )}
      <div className="py-1.5 pl-[3rem] sm:pl-[6.75rem]">
        <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs text-muted-foreground" onClick={() => setDialog({})}>
          <AddIcon className="size-3.5" />
          Add item
        </Button>
      </div>
      <BudgetItemDialog
        categoryId={cat.id}
        categoryName={cat.name}
        item={dialog?.item}
        open={dialog !== null}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}

function CategoryRow({ cat }: { cat: SettingsCategory }) {
  const [expanded, setExpanded] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const n = cat.budgetItems.length;

  return (
    <li>
      {/* The name button stretches over the whole row (after:inset-0), so a
          click anywhere opens Edit; chevron, swatch and Choose block sit above it. */}
      <div className={cn(CATEGORY_GRID, "relative transition-colors hover:bg-muted/20")}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Hide" : "Show"} budget items for ${cat.name}`}
          className="relative z-10 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronDownIcon className={cn("size-4 transition-transform", expanded && "rotate-180")} />
        </button>
        <span className="flex min-w-0 items-center gap-3">
          <CategorySwatchButton cat={cat} onClick={() => setStyleOpen(true)} />
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="flex min-w-0 flex-col text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-medium">{cat.name}</span>
              {cat.budgetItems.some((i) => i.isBill) && <StatusChip tone="neutral">Bill</StatusChip>}
            </span>
            <span className="text-xs text-muted-foreground">{n === 0 ? "No budget" : `${n} ${n === 1 ? "item" : "items"}`}</span>
          </button>
        </span>
        <span className="flex items-center justify-end gap-3 text-sm">
          {cat.block === null && total(cat.budgetItems) > 0 && (
            <Button variant="outline" size="sm" className="relative z-10 max-sm:hidden" onClick={() => setEditOpen(true)}>
              Choose block
            </Button>
          )}
          <Money value={total(cat.budgetItems)} compact className="sm:hidden" />
          <Money value={total(cat.budgetItems)} className="max-sm:hidden" />
        </span>
      </div>
      {expanded && <BudgetPanel cat={cat} />}
      <CategoryDialog cat={cat} open={editOpen} onClose={() => setEditOpen(false)} />
      <CategoryStyleDialog cat={cat} open={styleOpen} onClose={() => setStyleOpen(false)} />
    </li>
  );
}

type FilterBlock = "ALL" | SpendingBlock;
type SortBy = "name" | "amount";

const FILTER_OPTIONS: { value: FilterBlock; label: string }[] = [
  { value: "ALL", label: "All" },
  ...BLOCK_ORDER.map((b) => ({ value: b, label: BLOCK_META[b].label })),
];

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "amount", label: "Amount" },
];

type Listed = SettingsCategory & { budget: number };

const withBudget = (c: SettingsCategory): Listed => ({ ...c, budget: total(c.budgetItems) });

function visibleGroups(categories: SettingsCategory[], filter: FilterBlock, sortBy: SortBy): BlockGroup<Listed>[] {
  const listed = categories
    .filter((c) => filter === "ALL" || c.block === filter)
    .map(withBudget)
    .sort((a, b) => (sortBy === "amount" ? b.budget - a.budget : a.name.localeCompare(b.name)));
  return groupByBlock(listed);
}

const GROUP_DOT: Record<"UNSORTED" | "OUTSIDE", string> = { UNSORTED: "bg-warning", OUTSIDE: "bg-border" };

function GroupDot({ groupKey }: { groupKey: GroupKey }) {
  const dot = groupKey === "UNSORTED" || groupKey === "OUTSIDE" ? GROUP_DOT[groupKey] : BLOCK_META[groupKey].dot;
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-sm", dot)} />;
}

function GroupHeader({ group }: { group: BlockGroup<Listed> }) {
  const { label, description } = groupLabel(group.key);
  const n = group.categories.length;
  return (
    <li className={cn("grid grid-cols-[1fr_auto] items-baseline gap-x-4 bg-muted/30 px-4 pt-3 pb-2", group.key === "UNSORTED" && "bg-warning/10")}>
      <span className="flex items-center gap-2 text-sm font-semibold">
        <GroupDot groupKey={group.key} />
        {label}
        <span className="text-xs font-normal text-muted-foreground">
          · {n} {n === 1 ? "category" : "categories"}
        </span>
      </span>
      {group.key === "OUTSIDE" ? (
        <span />
      ) : (
        <span className="text-sm font-semibold">
          <Money value={group.budget} /> <span className="font-normal text-muted-foreground">/ mo</span>
        </span>
      )}
      <span className="col-span-2 text-xs text-muted-foreground">{description}</span>
    </li>
  );
}

function Totals({ categories }: { categories: SettingsCategory[] }) {
  const groups = groupByBlock(categories.map(withBudget)).filter((g) => g.key !== "OUTSIDE");
  const all = groups.reduce((s, g) => s + g.budget, 0);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border/60 px-4 py-2.5 text-sm">
      <span className="text-xs tracking-wide text-muted-foreground uppercase">Totals</span>
      {groups.map((g) => (
        <span key={g.key} className="flex items-center gap-1.5">
          <GroupDot groupKey={g.key} />
          <span className="text-muted-foreground">{g.key === "UNSORTED" ? "No block" : groupLabel(g.key).label}</span>
          <Money value={g.budget} />
        </span>
      ))}
      <span className="font-medium sm:ml-auto">
        <Money value={all} /> / mo
      </span>
    </div>
  );
}

function EmptyRow({ children }: { children: React.ReactNode }) {
  return <li className="px-4 py-6 text-center text-sm text-muted-foreground">{children}</li>;
}

export function CategoryList({ categories }: { categories: SettingsCategory[] }) {
  const [filter, setFilter] = useState<FilterBlock>("ALL");
  const [sortBy, setSortBy] = useState<SortBy>("name");
  const groups = visibleGroups(categories, filter, sortBy);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl ariaLabel="Filter by block" size="sm" value={filter} onChange={setFilter} options={FILTER_OPTIONS} />
        <SegmentedControl ariaLabel="Sort by" size="sm" value={sortBy} onChange={setSortBy} options={SORT_OPTIONS} />
      </div>

      <div className="overflow-hidden rounded-2xl border border-border/60 bg-card">
        <ul className="divide-y divide-border/40">
          {groups.flatMap((g) => [
            <GroupHeader key={`h-${g.key}`} group={g} />,
            ...g.categories.map((cat) => <CategoryRow key={cat.id} cat={cat} />),
          ])}
          {categories.length === 0 && <EmptyRow>No categories yet.</EmptyRow>}
          {categories.length > 0 && groups.length === 0 && (
            <EmptyRow>No {filter === "ALL" ? "" : `${BLOCK_META[filter].label} `}categories.</EmptyRow>
          )}
        </ul>
      </div>

      {categories.length > 0 && <Totals categories={categories} />}
    </div>
  );
}
