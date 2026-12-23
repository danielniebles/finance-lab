// Where a vault's money came from (ADR-094), so that moving it or giving it
// back leaves every wallet right. Pure, no Prisma: the dialog uses it too.

export type MoneyKind =
  /** Left a wallet as a categorized expense (ADR-045). */
  | "spent"
  /** Taken off a wallet's balance with no expense (legacy, or moved from another vault). */
  | "earmarked"
  /** Only written down in the vault: no wallet ever gave it. */
  | "unsourced";

export type OriginEntry = {
  amount: number;
  date: Date;
  createdAt: Date;
  sourceWalletId: string | null;
  sourceAccountId: string | null;
  transaction: { walletId: string | null; appCategoryId: string | null } | null;
};

export type MoneyPart = {
  kind: MoneyKind;
  amount: number;
  walletId: string | null;
  accountId: string | null;
  categoryId: string | null;
};

function partOf(e: OriginEntry): Omit<MoneyPart, "amount"> {
  if (e.transaction) {
    return { kind: "spent", walletId: e.sourceWalletId ?? e.transaction.walletId, accountId: e.sourceAccountId, categoryId: e.transaction.appCategoryId };
  }
  if (e.sourceWalletId) return { kind: "earmarked", walletId: e.sourceWalletId, accountId: e.sourceAccountId, categoryId: null };
  return { kind: "unsourced", walletId: null, accountId: null, categoryId: null };
}

/** Adds up the parts that `keyOf` calls the same, in the order they first appear. */
export function mergeParts(parts: MoneyPart[], keyOf: (p: MoneyPart) => string): MoneyPart[] {
  const merged = new Map<string, MoneyPart>();
  for (const p of parts) {
    const same = merged.get(keyOf(p));
    if (same) same.amount += p.amount;
    else merged.set(keyOf(p), { ...p });
  }
  return [...merged.values()];
}

/** The deposits that make up today's balance, oldest first: what was spent used the oldest ones. */
export function moneyHeld(entries: OriginEntry[]): MoneyPart[] {
  let left = entries.reduce((s, e) => s + e.amount, 0);
  const newestFirst = entries
    .filter((e) => e.amount > 0)
    .sort((a, b) => b.date.getTime() - a.date.getTime() || b.createdAt.getTime() - a.createdAt.getTime());
  const held: MoneyPart[] = [];
  for (const e of newestFirst) {
    if (left <= 0) break;
    const amount = Math.min(left, e.amount);
    held.push({ ...partOf(e), amount });
    left -= amount;
  }
  return held.reverse();
}

/** The first `amount` of the money held, oldest first. */
export function takeMoney(held: MoneyPart[], amount: number): MoneyPart[] {
  let left = amount;
  const taken: MoneyPart[] = [];
  for (const p of held) {
    if (left <= 0) break;
    const part = Math.min(left, p.amount);
    taken.push({ ...p, amount: part });
    left -= part;
  }
  return taken;
}

export type VaultOrigin = {
  /** The wallet the latest of it came from. */
  walletId: string | null;
  /** The part no wallet ever gave. */
  unsourced: number;
};

export function vaultOrigin(entries: OriginEntry[]): VaultOrigin {
  const held = moneyHeld(entries);
  return {
    walletId: held.filter((p) => p.walletId).at(-1)?.walletId ?? null,
    unsourced: held.filter((p) => p.kind === "unsourced").reduce((s, p) => s + p.amount, 0),
  };
}

/** What happens to an archived vault's balance. `walletId` is null only when no wallet gave any of it. */
export type ArchiveMoney = { to: "wallet"; walletId: string | null } | { to: "vault"; vaultId: string };
