import type { InstallmentRow, MonthSummary, DueThisMonth } from "@/lib/queries/installments";

// ─── Rate conversion helpers ──────────────────────────────────────────────────

/**
 * Converts an effective annual rate (EA) to a monthly effective rate.
 *   r_monthly = (1 + EA/100)^(1/12) - 1
 */
export function eaToMonthly(annualEA: number): number {
  return Math.pow(1 + annualEA / 100, 1 / 12) - 1;
}

/**
 * Converts a monthly effective rate (m.v.) to an effective annual rate (EA).
 *   EA = (1 + r_monthly/100)^12 - 1   (result as a percentage)
 */
export function monthlyToEA(monthlyRate: number): number {
  return (Math.pow(1 + monthlyRate / 100, 12) - 1) * 100;
}

// ─── Amortization ─────────────────────────────────────────────────────────────

/**
 * Capital per installment — stored as monthlyAmount in the DB.
 * Always P/n regardless of interest rate.
 * (German system: fixed capital + variable interest on top.)
 */
export function computeMonthlyAmount(
  totalAmount: number,
  numInstallments: number,
): number {
  return Math.round(totalAmount / numInstallments);
}

/** Where a slot sits on its card's billing calendar (ADR-071). */
export type InstallmentBilling = {
  /** Date of the first payment; slot k is due k − 1 months later. */
  startDate: Date;
  /** Card statement closing day; null = no card / unknown → a flat 30-day month. */
  closingDay: number | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC timestamp of the closing day in (year, month), clamped to the month's length (31 → Feb 28). */
function closingOn(year: number, month: number, closingDay: number): number {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(closingDay, lastDay));
}

/**
 * Days in the billing period a payment due on `due` covers: from the closing
 * before the statement's closing to that closing (the last one strictly
 * before `due`). E.g. closing 28, due 10 Dec → 28 Oct → 28 Nov = 31 days.
 */
export function billingPeriodDays(due: Date, closingDay: number): number {
  const y = due.getUTCFullYear();
  const m = due.getUTCMonth();
  let close = closingOn(y, m, closingDay);
  if (close >= Date.UTC(y, m, due.getUTCDate())) close = closingOn(y, m - 1, closingDay);
  const c = new Date(close);
  const prev = closingOn(c.getUTCFullYear(), c.getUTCMonth() - 1, closingDay);
  return Math.round((close - prev) / DAY_MS);
}

/** Days of interest slot k is charged: its billing period, or 30 without a card calendar. */
export function slotInterestDays(installmentNum: number, billing?: InstallmentBilling): number {
  if (!billing || billing.closingDay == null) return 30;
  const due = new Date(billing.startDate);
  due.setUTCMonth(due.getUTCMonth() + (installmentNum - 1));
  return billingPeriodDays(due, billing.closingDay);
}

/**
 * Actual total amount due for installment number k (1-based).
 *
 * German amortization (cuota decreciente), interest accrued by day the way
 * Colombian card issuers bill it (ADR-071):
 *   capital    = P / n                                     (fixed)
 *   balance_k  = P × (n − k + 1) / n                       (decreasing)
 *   interest_k = balance_k × (monthlyRate / 100) / 30 × days_k
 *   total_k    = capital + interest_k
 * days_k = days between the two statement closings slot k is billed for
 * (billingPeriodDays); 30 when there is no card calendar, which gives the
 * plain balance × monthlyRate.
 *
 * When monthlyInterestRate is null/0 → total_k = capital = P/n.
 *
 * Pure function — safe in server components, queries, and client components.
 */
export function computeInstallmentDue(
  totalAmount: number,
  numInstallments: number,
  installmentNum: number,
  monthlyInterestRate?: number | null,
  billing?: InstallmentBilling,
): number {
  const capital = Math.round(totalAmount / numInstallments);
  if (!monthlyInterestRate || monthlyInterestRate === 0) return capital;
  const balance = totalAmount * (numInstallments - installmentNum + 1) / numInstallments;
  const days = slotInterestDays(installmentNum, billing);
  return Math.round(capital + balance * (monthlyInterestRate / 100 / 30) * days);
}

type InterestPlan = Pick<
  InstallmentRow,
  "totalAmount" | "numInstallments" | "monthlyInterestRate" | "startDate" | "cardClosingDay"
>;

/** Interest in slot k: what it costs minus its fixed capital (ADR-071). 0 without a rate. */
export function slotInterest(inst: InterestPlan, installmentNum: number): number {
  if (!inst.monthlyInterestRate) return 0;
  const due = computeInstallmentDue(inst.totalAmount, inst.numInstallments, installmentNum, inst.monthlyInterestRate, {
    startDate: inst.startDate,
    closingDay: inst.cardClosingDay,
  });
  return due - Math.round(inst.totalAmount / inst.numInstallments);
}

/** Interest still to pay: every slot not paid yet, earlier unpaid ones included (ADR-075). */
export function interestLeft(inst: InterestPlan & Pick<InstallmentRow, "payments">): number {
  if (!inst.monthlyInterestRate) return 0;
  let sum = 0;
  for (let n = 1; n <= inst.numInstallments; n++) {
    if (!inst.payments.some((p) => p.installmentNum === n)) sum += slotInterest(inst, n);
  }
  return sum;
}

/**
 * Capital still owed. 0 once every slot is paid: monthlyAmount is rounded, so
 * total − paid × monthly can leave a few pesos of rounding residue.
 */
export function computeRemaining(
  totalAmount: number,
  numInstallments: number,
  monthlyAmount: number,
  installmentsPaid: number,
): number {
  if (installmentsPaid >= numInstallments) return 0;
  return Math.max(0, totalAmount - installmentsPaid * monthlyAmount);
}

// ─── Month summary computation (pure, client-safe) ────────────────────────────

/** Returns true if the nth payment (1-based) of an installment falls in the given month/year. */
export function isDueInMonth(
  startDate: Date,
  installmentNum: number,
  month: number,
  year: number,
): boolean {
  const d = new Date(startDate);
  d.setMonth(d.getMonth() + (installmentNum - 1));
  return d.getMonth() + 1 === month && d.getFullYear() === year;
}

/**
 * Pure synchronous computation of MonthSummary from a pre-fetched installments array.
 * Client-safe — no DB access. Used for client-side filtering.
 */
export function computeMonthSummary(
  month: number,
  year: number,
  installments: InstallmentRow[],
): MonthSummary {
  const dueThisMonth: DueThisMonth[] = [];

  for (const inst of installments) {
    for (let n = 1; n <= inst.numInstallments; n++) {
      if (isDueInMonth(inst.startDate, n, month, year)) {
        const payment = inst.payments.find((p) => p.installmentNum === n) ?? null;
        dueThisMonth.push({
          installment: inst,
          installmentNum: n,
          amount: computeInstallmentDue(
            inst.totalAmount,
            inst.numInstallments,
            n,
            inst.monthlyInterestRate,
            { startDate: inst.startDate, closingDay: inst.cardClosingDay },
          ),
          payment: payment ? { id: payment.id, paidAt: payment.paidAt } : null,
        });
      }
    }
  }

  const totalObligation = dueThisMonth.reduce((s, d) => s + d.amount, 0);
  const totalPaid = dueThisMonth
    .filter((d) => d.payment !== null)
    .reduce((s, d) => s + d.amount, 0);
  const totalDue = totalObligation - totalPaid;
  const activeCount = installments.filter((i) => i.status === "Active").length;
  const totalRemainingDebt = installments.reduce((s, i) => s + i.remaining, 0);

  dueThisMonth.sort((a, b) => {
    if (a.payment === null && b.payment !== null) return -1;
    if (a.payment !== null && b.payment === null) return 1;
    return 0;
  });

  return { totalObligation, totalPaid, totalDue, activeCount, totalRemainingDebt, dueThisMonth };
}

/**
 * Unpaid slots due before (month, year), oldest first. They aren't part of
 * that month's list (computeMonthSummary), so a slot nobody has paid yet —
 * typically a debtor's — would otherwise drop out of sight once its month
 * has passed.
 */
export function overdueSlots(month: number, year: number, installments: InstallmentRow[]): DueThisMonth[] {
  const viewed = year * 12 + (month - 1);
  const slots: DueThisMonth[] = [];
  for (const inst of installments) {
    for (let n = 1; n <= inst.numInstallments; n++) {
      const d = new Date(inst.startDate);
      d.setMonth(d.getMonth() + (n - 1));
      const at = d.getFullYear() * 12 + d.getMonth();
      if (at >= viewed) break;
      if (inst.payments.some((p) => p.installmentNum === n)) continue;
      slots.push({
        installment: inst,
        installmentNum: n,
        amount: computeInstallmentDue(inst.totalAmount, inst.numInstallments, n, inst.monthlyInterestRate, {
          startDate: inst.startDate,
          closingDay: inst.cardClosingDay,
        }),
        payment: null,
        overdueFrom: { month: d.getMonth() + 1, year: d.getFullYear() },
      });
    }
  }
  const key = (s: DueThisMonth) => (s.overdueFrom ? s.overdueFrom.year * 12 + s.overdueFrom.month : 0);
  return slots.sort((a, b) => key(a) - key(b));
}
