// Display helpers for the Installments page — pure and client-safe (type-only
// imports), so due-date labels and ordering are unit-testable.

import type { CreditCardSummary, DueThisMonth, InstallmentRow } from "@/lib/queries/installments";
import type { Tone } from "@/lib/status";
import { interestLeft, slotInterest } from "@/lib/installment-utils";
import { appToday, utcDayNumber } from "@/lib/financial-period-utils";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type DueLabel = { label: string; tone: Tone };

/** Whole calendar days from today (in APP_TIME_ZONE) to a UTC-midnight day (negative when past, ADR-081). */
function daysUntil(day: Date, now: Date): number {
  return utcDayNumber(day) - utcDayNumber(appToday(now));
}

/**
 * Label for a card's payment due day in the viewed (month, year).
 * The month containing `today` gets relative wording ("Due today",
 * "Due in 3 days", "Was due Oct 5"), and so does a due date in the next few
 * days of a later month (the page defaults to the financial month, which
 * runs ahead of the calendar from the start day on). Otherwise the plain date.
 */
export function dueLabel(dueDay: number | null, month: number, year: number, today: Date = new Date()): DueLabel {
  if (dueDay === null) return { label: "This month", tone: "neutral" };
  const plain = `${MONTHS_SHORT[month - 1]} ${dueDay}`;
  const t = appToday(today);
  const isCurrent = t.getUTCMonth() + 1 === month && t.getUTCFullYear() === year;
  const days = daysUntil(new Date(Date.UTC(year, month - 1, dueDay)), today);
  if (!isCurrent && (days < 0 || days > 3)) return { label: `Due ${plain}`, tone: "neutral" };
  if (days < 0) return { label: `Was due ${plain}`, tone: "danger" };
  if (days === 0) return { label: "Due today", tone: "danger" };
  if (days <= 3) return { label: `Due in ${days} ${days === 1 ? "day" : "days"}`, tone: "caution" };
  return { label: `Due ${plain}`, tone: "neutral" };
}

/** Chip for an unpaid slot from an earlier month: "Was due Sep 10" (with the year when it isn't the viewed one). */
export function overdueLabel(from: { month: number; year: number }, dueDay: number | null, viewedYear: number): DueLabel {
  const year = from.year === viewedYear ? "" : ` ${from.year}`;
  return { label: `Was due ${MONTHS_SHORT[from.month - 1]}${dueDay === null ? "" : ` ${dueDay}`}${year}`, tone: "danger" };
}

/** A row's chip: none once paid, "Was due …" for an earlier month's slot, else this month's due label. */
export function slotChip(due: DueThisMonth, dueDay: number | null, month: number, year: number, today?: Date): DueLabel | null {
  if (due.payment !== null) return null;
  return due.overdueFrom ? overdueLabel(due.overdueFrom, dueDay, year) : dueLabel(dueDay, month, year, today);
}

const unpaid = (d: DueThisMonth) => d.payment === null;

/** Card chip: "Paid" once every slot due on it this month is paid, else its due label. */
export function cardStatus(
  card: Pick<CreditCardSummary, "id" | "paymentDueDay" | "monthlyObligation">,
  dues: DueThisMonth[],
  month: number,
  year: number,
  today?: Date,
): DueLabel | null {
  const onCard = dues.filter((d) => d.installment.cardId === card.id);
  if (onCard.length === 0) return null;
  if (!onCard.some(unpaid)) return { label: "Paid", tone: "positive" };
  return dueLabel(card.paymentDueDay, month, year, today);
}

/** The card with unpaid slots whose due day comes first, or null. */
export function nextCardDue(
  cards: CreditCardSummary[],
  dues: DueThisMonth[],
): { card: CreditCardSummary; amount: number } | null {
  const candidates = cards
    .map((card) => ({
      card,
      amount: dues.filter((d) => unpaid(d) && d.installment.cardId === card.id).reduce((s, d) => s + d.amount, 0),
    }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => (a.card.paymentDueDay ?? 99) - (b.card.paymentDueDay ?? 99));
  return candidates[0] ?? null;
}

/** Unpaid first (they need action), each group in its original order. */
export function splitDues(dues: DueThisMonth[]): { toPay: DueThisMonth[]; paid: DueThisMonth[] } {
  return { toPay: dues.filter(unpaid), paid: dues.filter((d) => !unpaid(d)) };
}

/** Active first, then closest to finishing (highest share paid). */
export function sortInstallments(rows: InstallmentRow[]): InstallmentRow[] {
  const share = (r: InstallmentRow) => (r.numInstallments > 0 ? r.installmentsPaid / r.numInstallments : 1);
  return [...rows].sort(
    (a, b) =>
      Number(a.status === "Finished") - Number(b.status === "Finished") || share(b) - share(a),
  );
}

export type PayAllGroup =
  | { kind: "own" }
  | { kind: "debtor"; debtorId: string; fundingAccountId: string }
  | { kind: "mixed" };

/**
 * What a "Pay all" selection pays for (ADR-060). One payment = one
 * transaction, so the selection must be a single group: only your own
 * installments, or only one debtor's (same funding account) — those become
 * one loan linked to that transaction. Anything else is "mixed" and can't be
 * paid together, since each group may well leave from a different wallet.
 * An installment lends money only when it has both a debtor and a funding account.
 */
export function payAllGroup(rows: { debtorId: string | null; fundingAccountId: string | null }[]): PayAllGroup {
  const keys = new Set(
    rows.map((r) => (r.debtorId && r.fundingAccountId ? `${r.debtorId}|${r.fundingAccountId}` : "own")),
  );
  if (keys.size > 1) return { kind: "mixed" };
  const [key] = keys;
  if (!key || key === "own") return { kind: "own" };
  const [debtorId, fundingAccountId] = key.split("|");
  return { kind: "debtor", debtorId, fundingAccountId };
}

/** Loan note for installment slots paid on a debtor's behalf: "Cuota 3/12 — Phone, Cuota 1/6 — Tires". */
export function installmentLoanNote(
  slots: { installmentNum: number; numInstallments: number; description: string }[],
): string {
  return slots.map((s) => `Cuota ${s.installmentNum}/${s.numInstallments} — ${s.description}`).join(", ");
}

// ─── Whose filter + interest (ADR-075) ────────────────────────────────────────

export type Whose = "all" | "mine" | "debtors";

type Owned = { debtorId: string | null; fundingAccountId: string | null };

/** Bought for someone else: it has a debtor or is funded from a debtor's account (ADR-068). */
export function isForDebtor(r: Owned): boolean {
  return r.debtorId !== null || r.fundingAccountId !== null;
}

export function filterByWhose<T extends Owned>(rows: T[], whose: Whose): T[] {
  if (whose === "all") return rows;
  return rows.filter((r) => isForDebtor(r) === (whose === "debtors"));
}

/** Active installments per filter option, for the segment labels. */
export function whoseCounts(rows: (Owned & { status: InstallmentRow["status"] })[]): Record<Whose, number> {
  const active = rows.filter((r) => r.status === "Active");
  const debtors = active.filter(isForDebtor).length;
  return { all: active.length, mine: active.length - debtors, debtors };
}

export type InterestSummary = {
  /** Interest still to pay on the installments the hero is about. */
  left: number;
  /** Part of `left` in this month's unpaid slots. */
  thisMonth: number;
  /** Debtors' interest still to pay, named apart under "All"; 0 otherwise. */
  debtorsLeft: number;
};

/**
 * Interest for the summary hero. "All" and "Mine" count your own
 * installments (debtors pay theirs back, so it isn't your cost); "All" names
 * the debtors' part apart. "For debtors" counts theirs.
 */
export function interestSummary(rows: InstallmentRow[], dues: DueThisMonth[], whose: Whose): InterestSummary {
  const counted = (r: Owned) => isForDebtor(r) === (whose === "debtors");
  const sumLeft = (pick: (r: Owned) => boolean) => rows.filter(pick).reduce((s, r) => s + interestLeft(r), 0);
  const thisMonth = dues
    .filter((d) => unpaid(d) && counted(d.installment))
    .reduce((s, d) => s + slotInterest(d.installment, d.installmentNum), 0);
  return {
    left: sumLeft(counted),
    thisMonth,
    debtorsLeft: whose === "all" ? sumLeft(isForDebtor) : 0,
  };
}

/** Row meta for the purchase date: "bought Mar 22", with the year when it isn't this one. */
export function boughtLabel(purchaseDate: Date | null, today: Date = new Date()): string | null {
  if (!purchaseDate) return null;
  // A stored date reads as its UTC day; "this year" is today's in APP_TIME_ZONE (ADR-081).
  const d = new Date(purchaseDate);
  const year = d.getUTCFullYear() === appToday(today).getUTCFullYear() ? "" : `, ${d.getUTCFullYear()}`;
  return `bought ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}${year}`;
}
