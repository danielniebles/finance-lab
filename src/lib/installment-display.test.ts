import { describe, expect, it } from "vitest";
import type { CreditCardSummary, DueThisMonth, InstallmentRow } from "@/lib/queries/installments";
import { boughtLabel, cardStatus, dueLabel, filterByWhose, installmentLoanNote, interestSummary, isForDebtor, overdueLabel, nextCardDue, payAllGroup, sortInstallments, splitDues, whoseCounts } from "./installment-display";

const today = new Date(2026, 9, 5, 12); // noon 5 Oct 2026: the same day in Bogotá from any TZ (ADR-081)

function due(cardId: string | null, amount: number, paid: boolean): DueThisMonth {
  return {
    installment: { id: `${cardId}-${amount}`, cardId, numInstallments: 12 } as InstallmentRow,
    installmentNum: 1,
    amount,
    payment: paid ? { id: "p", paidAt: today } : null,
  };
}

const card = (id: string, day: number | null) =>
  ({ id, name: id, paymentDueDay: day, monthlyObligation: 1, color: null, creditLimit: null, outstandingDebt: 0, installmentCount: 1 }) as CreditCardSummary;

describe("dueLabel", () => {
  it("uses relative wording in the current month", () => {
    expect(dueLabel(5, 10, 2026, today)).toEqual({ label: "Due today", tone: "danger" });
    expect(dueLabel(7, 10, 2026, today)).toEqual({ label: "Due in 2 days", tone: "caution" });
    expect(dueLabel(10, 10, 2026, today)).toEqual({ label: "Due Oct 10", tone: "neutral" });
    expect(dueLabel(2, 10, 2026, today).label).toBe("Was due Oct 2");
  });
  it("shows the plain date for other months", () => {
    expect(dueLabel(10, 11, 2026, today)).toEqual({ label: "Due Nov 10", tone: "neutral" });
  });
  it("uses relative wording for a due date in the next days of the next month", () => {
    const oct30 = new Date(2026, 9, 30, 12);
    expect(dueLabel(1, 11, 2026, oct30)).toEqual({ label: "Due in 2 days", tone: "caution" });
    expect(dueLabel(10, 11, 2026, oct30)).toEqual({ label: "Due Nov 10", tone: "neutral" });
    const dec30 = new Date(2026, 11, 30, 12);
    expect(dueLabel(2, 1, 2027, dec30)).toEqual({ label: "Due in 3 days", tone: "caution" });
  });
});

describe("cardStatus", () => {
  it("is Paid once every slot on the card is paid", () => {
    expect(cardStatus(card("nu", 5), [due("nu", 10, true)], 10, 2026, today)?.label).toBe("Paid");
    expect(cardStatus(card("nu", 5), [due("nu", 10, false)], 10, 2026, today)?.label).toBe("Due today");
    expect(cardStatus(card("nu", 5), [], 10, 2026, today)).toBeNull();
  });
});

describe("nextCardDue", () => {
  it("picks the earliest due day with money still owed", () => {
    const next = nextCardDue(
      [card("rappi", 10), card("nu", 5), card("fala", 1)],
      [due("rappi", 300, false), due("nu", 322, false), due("fala", 100, true)],
    );
    expect(next?.card.id).toBe("nu");
    expect(next?.amount).toBe(322);
  });
});

describe("splitDues / sortInstallments", () => {
  it("puts unpaid first", () => {
    const { toPay, paid } = splitDues([due("a", 1, true), due("b", 2, false)]);
    expect(toPay).toHaveLength(1);
    expect(paid).toHaveLength(1);
  });
  it("orders active by share paid, finished last", () => {
    const r = (id: string, paid: number, n: number, status: "Active" | "Finished" = "Active") =>
      ({ id, installmentsPaid: paid, numInstallments: n, status }) as InstallmentRow;
    expect(sortInstallments([r("a", 1, 12), r("b", 5, 6), r("c", 1, 1, "Finished")]).map((x) => x.id)).toEqual(["b", "a", "c"]);
  });
});

describe("payAllGroup", () => {
  const own = { debtorId: null, fundingAccountId: null };
  const ana = { debtorId: "ana", fundingAccountId: "nu" };

  it("only your own installments → own", () => {
    expect(payAllGroup([own, own])).toEqual({ kind: "own" });
  });
  it("a debtor without a funding account lends nothing → own", () => {
    expect(payAllGroup([own, { debtorId: "ana", fundingAccountId: null }])).toEqual({ kind: "own" });
  });
  it("one debtor's installments → that debtor's group", () => {
    expect(payAllGroup([ana, ana])).toEqual({ kind: "debtor", debtorId: "ana", fundingAccountId: "nu" });
  });
  it("own + a debtor's, two debtors, or one debtor from two accounts → mixed", () => {
    expect(payAllGroup([own, ana]).kind).toBe("mixed");
    expect(payAllGroup([ana, { debtorId: "luis", fundingAccountId: "nu" }]).kind).toBe("mixed");
    expect(payAllGroup([ana, { debtorId: "ana", fundingAccountId: "bancolombia" }]).kind).toBe("mixed");
  });
});

describe("installmentLoanNote", () => {
  it("lists every slot the loan covers", () => {
    expect(
      installmentLoanNote([
        { installmentNum: 3, numInstallments: 12, description: "Phone" },
        { installmentNum: 1, numInstallments: 6, description: "Tires" },
      ]),
    ).toBe("Cuota 3/12 — Phone, Cuota 1/6 — Tires");
  });
});

describe("overdueLabel", () => {
  it("names the missed month, with the year only when it differs", () => {
    expect(overdueLabel({ month: 9, year: 2026 }, 10, 2026)).toEqual({ label: "Was due Sep 10", tone: "danger" });
    expect(overdueLabel({ month: 12, year: 2025 }, null, 2026).label).toBe("Was due Dec 2025");
  });
});

describe("whose filter", () => {
  const row = (id: string, debtorId: string | null, fundingAccountId: string | null, status: "Active" | "Finished" = "Active") =>
    ({ id, debtorId, fundingAccountId, status }) as InstallmentRow;
  const rows = [row("own", null, null), row("debtor", "d1", null), row("funded", null, "acc"), row("done", null, null, "Finished")];

  it("treats a debtor or a funding account as bought for someone else", () => {
    expect(isForDebtor(rows[0])).toBe(false);
    expect(isForDebtor(rows[1])).toBe(true);
    expect(isForDebtor(rows[2])).toBe(true);
  });

  it("filters rows by whose they are", () => {
    expect(filterByWhose(rows, "all")).toHaveLength(4);
    expect(filterByWhose(rows, "mine").map((r) => r.id)).toEqual(["own", "done"]);
    expect(filterByWhose(rows, "debtors").map((r) => r.id)).toEqual(["debtor", "funded"]);
  });

  it("counts active installments per option", () => {
    expect(whoseCounts(rows)).toEqual({ all: 3, mine: 1, debtors: 2 });
  });
});

describe("interestSummary", () => {
  // 1.200 over 12 at 1% m.v., no card: slot k interest = 13 − k; all 12 unpaid → 78 left.
  const plan = (id: string, debtorId: string | null) =>
    ({
      id, debtorId, fundingAccountId: null, totalAmount: 1200, numInstallments: 12, monthlyInterestRate: 1,
      startDate: new Date(2026, 6, 10), cardClosingDay: null, payments: [], status: "Active",
    }) as unknown as InstallmentRow;
  const own = plan("own", null);
  const theirs = plan("theirs", "d1");
  const slot = (installment: InstallmentRow, n: number, isPaid = false): DueThisMonth => ({
    installment, installmentNum: n, amount: 0, payment: isPaid ? { id: "p", paidAt: today } : null,
  });
  const dues = [slot(own, 3), slot(theirs, 3), slot(own, 2, true)];

  it("counts your own under All and names the debtors' part apart", () => {
    expect(interestSummary([own, theirs], dues, "all")).toEqual({ left: 78, thisMonth: 10, debtorsLeft: 78 });
  });

  it("counts only yours under Mine and only theirs under For debtors", () => {
    expect(interestSummary([own], dues, "mine")).toEqual({ left: 78, thisMonth: 10, debtorsLeft: 0 });
    expect(interestSummary([theirs], dues, "debtors")).toEqual({ left: 78, thisMonth: 10, debtorsLeft: 0 });
  });
});

describe("boughtLabel", () => {
  it("shows the purchase date, with the year only when it isn't this one", () => {
    expect(boughtLabel(new Date(Date.UTC(2026, 2, 22, 12)), today)).toBe("bought Mar 22");
    expect(boughtLabel(new Date(Date.UTC(2025, 10, 3, 12)), today)).toBe("bought Nov 3, 2025");
    expect(boughtLabel(null, today)).toBeNull();
  });
});
