// Money a vault gives back to a wallet (ADR-094): a positive transaction
// linked to its vault entry. Setting it aside counted as spending, so giving
// it back takes that spending away; it's never income.

type Flow = { amount: number; vaultEntry?: unknown };

export const isVaultRefund = (t: Flow): boolean => t.amount > 0 && !!t.vaultEntry;

/** What a row adds to income. Transfers are the caller's to leave out. */
export const incomeOf = (t: Flow): number => (t.amount > 0 && !isVaultRefund(t) ? t.amount : 0);

/** What a row adds to spending: negative for a refund. */
export const spendOf = (t: Flow): number => (t.amount < 0 || isVaultRefund(t) ? -t.amount : 0);
