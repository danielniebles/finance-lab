// What's left over at the end of the month (ADR-093): how much of the
// spending wallet can go to known costs or savings without running short
// before payday. The reserve comes from the user's own spending in the same
// days of past months, not from a fixed number. Pure and client-safe.

/** The card shows only this close to payday: earlier, too much can still happen. */
export const LEFTOVER_DAYS = 7;
export const RESERVE_PERIODS = 6;
/** Moves are suggested in whole steps of this. */
export const LEFTOVER_STEP = 50_000;
const MIN_PERIODS = 3;

/**
 * What to keep until payday: the second-highest of what those days cost in
 * past months. It's enough in most months without one bad month deciding it.
 * Null with too little history to tell.
 */
export function reserveFrom(spent: number[]): number | null {
  if (spent.length < MIN_PERIODS) return null;
  return Math.round([...spent].sort((a, b) => b - a)[1]);
}

export type LeftoverInput = {
  daysLeft: number;
  balance: number;
  /** Bills, installments and card payments still to pay from it before payday. */
  committed: number;
  reserve: number | null;
};

export function spare(balance: number, committed: number, reserve: number): number {
  return Math.max(0, Math.floor((balance - committed - reserve) / LEFTOVER_STEP) * LEFTOVER_STEP);
}

/** What can be moved now, in whole steps; 0 when there's nothing to suggest. */
export function movableNow({ daysLeft, balance, committed, reserve }: LeftoverInput): number {
  if (daysLeft > LEFTOVER_DAYS || reserve === null) return 0;
  return spare(balance, committed, reserve);
}
