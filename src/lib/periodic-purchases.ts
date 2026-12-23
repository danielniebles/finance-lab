// Periodic purchases (ADR-084): Essentials bought every one to four months
// (home cleaning, eggs, the cat's litter). Spread over the months between
// buys they become a small monthly set-aside in a vault, so the month they
// land doesn't run over. Pure and client-safe; the query layer feeds it rows.

export const PERIODIC_VAULT = "Periodic purchases";
/** The budget item each category's set-aside goes in. */
export const PERIODIC_BUDGET_ITEM = "Periodic purchases";

const DAY_MS = 86_400_000;
const MONTH_DAYS = 30.44;
/** Rows of one purchase within this many days are one buy (two receipts, same trip). */
const SAME_BUY_DAYS = 7;
/** Buys needed in the window to call it periodic. */
export const MIN_BUYS = 3;
/** Below this median gap it's an everyday purchase; above, a yearly one. */
const MIN_GAP_MONTHS = 1.3;
const MAX_GAP_MONTHS = 4.5;
/** Not bought for this many gaps: it stopped (a pet that's gone). */
const STALE_GAPS = 2;
export const WINDOW_MONTHS = 12;
/** Buys below this share of the median are top-ups (a dozen eggs), not the purchase. */
const TOP_UP_SHARE = 0.3;
/** A median buy below this isn't worth a set-aside. */
export const MIN_AMOUNT = 50_000;

export type PurchaseRow = {
  date: Date;
  /** Always positive. */
  amount: number;
  categoryId: string;
  category: string;
  tags: string[];
  note: string | null;
};

/**
 * The part of a row detection looks at, by spending block. Essentials count by
 * tag and by note; Fixed only by tag, since its notes are bills paid a few
 * months at once (Admin, the phone plan), not purchases. Flexible isn't looked at.
 */
export function rowForBlock(block: string | null, row: PurchaseRow): PurchaseRow | null {
  if (block === "ESSENTIAL") return row;
  if (block === "FIXED" && row.tags.length > 0) return { ...row, note: null };
  return null;
}

export type PeriodicPurchase = {
  /** `categoryId:tag` or `categoryId:note`; what a dismissal stores. */
  key: string;
  name: string;
  categoryId: string;
  category: string;
  /** Median buy. */
  amount: number;
  /** Median months between buys, to the whole month: the vault's cadence. */
  everyMonths: number;
  /** amount ÷ everyMonths, whole pesos: what the vault asks for each month. */
  monthly: number;
  buys: number;
  lastOn: Date;
  nextOn: Date;
};

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** "home-clean" → "Home clean". */
function tagName(tag: string): string {
  const words = tag.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A row's purchase: its first tag, else its note; none when both are empty. */
export function purchaseOf(row: Pick<PurchaseRow, "categoryId" | "tags" | "note">): { key: string; name: string } | null {
  const tag = row.tags.find((t) => t.trim());
  if (tag) return { key: `${row.categoryId}:#${normalize(tag)}`, name: tagName(tag) };
  const note = (row.note ?? "").trim();
  if (!note) return null;
  return { key: `${row.categoryId}:${normalize(note)}`, name: note };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Rows a few days apart are one buy: summed, dated at the first. */
function buysOf(rows: PurchaseRow[]): { date: Date; amount: number }[] {
  const sorted = [...rows].sort((a, b) => a.date.getTime() - b.date.getTime());
  const buys: { date: Date; amount: number }[] = [];
  for (const r of sorted) {
    const last = buys[buys.length - 1];
    if (last && r.date.getTime() - last.date.getTime() <= SAME_BUY_DAYS * DAY_MS) last.amount += r.amount;
    else buys.push({ date: r.date, amount: r.amount });
  }
  return buys;
}

/** Every purchase a row belongs to: one per tag, plus its note. */
function purchasesOf(row: PurchaseRow): { key: string; name: string }[] {
  const tags = row.tags.flatMap((t) => purchaseOf({ categoryId: row.categoryId, tags: [t], note: null }) ?? []);
  const note = purchaseOf({ categoryId: row.categoryId, tags: [], note: row.note });
  return note ? [...tags, note] : tags;
}

function periodic(key: string, name: string, rows: PurchaseRow[], today: Date): PeriodicPurchase | null {
  const all = buysOf(rows);
  const typical = median(all.map((b) => b.amount));
  const buys = all.filter((b) => b.amount >= TOP_UP_SHARE * typical);
  if (buys.length < MIN_BUYS) return null;
  const gaps = buys.slice(1).map((b, i) => (b.date.getTime() - buys[i].date.getTime()) / DAY_MS / MONTH_DAYS);
  const gap = median(gaps);
  if (gap < MIN_GAP_MONTHS || gap > MAX_GAP_MONTHS) return null;
  const last = buys[buys.length - 1];
  if ((today.getTime() - last.date.getTime()) / DAY_MS / MONTH_DAYS > STALE_GAPS * gap) return null;
  const amount = median(buys.map((b) => b.amount));
  if (amount < MIN_AMOUNT) return null;
  const everyMonths = Math.max(1, Math.round(gap));
  return {
    key,
    name,
    categoryId: rows[0].categoryId,
    category: rows[0].category,
    amount,
    everyMonths,
    monthly: Math.round(amount / everyMonths),
    buys: buys.length,
    lastOn: last.date,
    nextOn: new Date(last.date.getTime() + Math.round(gap * MONTH_DAYS) * DAY_MS),
  };
}

/**
 * Purchases bought every 1.3–4.5 months and not stopped, biggest monthly
 * set-aside first. `budgeted` are keys a budget item already names (a
 * subscription), left out.
 */
export function detectPeriodicPurchases(rows: PurchaseRow[], today: Date, budgeted: Set<string> = new Set()): PeriodicPurchase[] {
  const groups = new Map<string, { name: string; rows: PurchaseRow[] }>();
  const byDate = [...rows].sort((a, b) => a.date.getTime() - b.date.getTime());
  for (const r of byDate) {
    for (const p of purchasesOf(r)) {
      if (budgeted.has(p.key)) continue;
      const group = groups.get(p.key) ?? { name: p.name, rows: [] };
      group.rows.push(r);
      group.name = p.name; // the latest spelling
      groups.set(p.key, group);
    }
  }
  const found = [...groups].flatMap(([key, g]) => {
    const p = periodic(key, g.name, g.rows, today);
    return p ? [{ p, rows: new Set(g.rows) }] : [];
  });
  return distinct(found).sort((a, b) => b.monthly - a.monthly);
}

/** A tag and a note naming the same buys are one purchase: keep the one with more buys. */
function distinct(found: { p: PeriodicPurchase; rows: Set<PurchaseRow> }[]): PeriodicPurchase[] {
  const kept: typeof found = [];
  for (const f of [...found].sort((a, b) => b.p.buys - a.p.buys)) {
    const overlaps = kept.some((k) => [...f.rows].filter((r) => k.rows.has(r)).length * 2 > f.rows.size);
    if (!overlaps) kept.push(f);
  }
  return kept.map((k) => k.p);
}

export type SetAsidePlan = {
  monthly: number;
  /** Per category: today's budget and what the set-aside adds to it. */
  budgets: { categoryId: string; category: string; budget: number; adds: number }[];
  plannedBefore: number;
  plannedAfter: number;
};

/**
 * What setting aside the included purchases changes: each category's budget
 * holds its set-aside every month, so the plan's saving drops by the total.
 */
export function setAsidePlan(
  included: Pick<PeriodicPurchase, "categoryId" | "category" | "monthly">[],
  budgetByCategory: Map<string, number>,
  plannedToSave: number,
): SetAsidePlan {
  const byCategory = new Map<string, SetAsidePlan["budgets"][number]>();
  for (const p of included) {
    const entry = byCategory.get(p.categoryId) ?? { categoryId: p.categoryId, category: p.category, budget: budgetByCategory.get(p.categoryId) ?? 0, adds: 0 };
    entry.adds += p.monthly;
    byCategory.set(p.categoryId, entry);
  }
  const monthly = included.reduce((s, p) => s + p.monthly, 0);
  return {
    monthly,
    budgets: [...byCategory.values()].sort((a, b) => b.adds - a.adds),
    plannedBefore: plannedToSave,
    plannedAfter: plannedToSave - monthly,
  };
}
