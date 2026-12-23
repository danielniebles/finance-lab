import { describe, expect, it } from "vitest";
import {
  addMonthsClamped,
  comingInRows,
  groupMoves,
  reopenLabel,
  buildOccurrences,
  declaredExpectedIncome,
  homeReminder,
  movedPercent,
  occurrenceDates,
  occurrenceLabel,
  rulesError,
  splitAmounts,
  canMarkReceived,
  ledgerEffect,
  freePercent,
  rulesTotal,
  percentToCover,
  recurringNeed,
  splitHorizon,
  vaultNeed,
  type IncomeSignal,
  type ScheduleLike,
} from "./income-display";

const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const stored = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12));

const prima: ScheduleLike = {
  id: "prima",
  name: "Prima",
  kind: "PRIMA",
  amount: 6_550_000,
  firstDate: stored(2026, 12, 20),
  cadenceMonths: 6,
  endedOn: null,
  walletId: "savings",
  accountId: "bancolombia",
};

const nomina: ScheduleLike = {
  id: "nomina",
  name: "Nómina",
  kind: "SALARY",
  amount: 6_262_480,
  firstDate: stored(2026, 11, 10),
  cadenceMonths: 1,
  endedOn: null,
  walletId: "daily",
  accountId: "bancolombia",
};

function tx(id: string, date: Date, amount: number, walletId: string): IncomeSignal {
  return { id, source: "transaction", date, amount, walletId, accountId: "bancolombia" };
}

describe("occurrenceDates", () => {
  it("repeats by cadence and clamps short months", () => {
    expect(addMonthsClamped(stored(2026, 1, 31), 1).toISOString().slice(0, 10)).toBe("2026-02-28");
    const dates = occurrenceDates(prima, utc(2026, 12, 1), utc(2028, 1, 1)).map((d) => d.toISOString().slice(0, 10));
    expect(dates).toEqual(["2026-12-20", "2027-06-20", "2027-12-20"]);
  });

  it("stops at endedOn and handles one-off income", () => {
    const ended = { ...prima, endedOn: stored(2027, 6, 1) };
    expect(occurrenceDates(ended, utc(2026, 1, 1), utc(2030, 1, 1))).toHaveLength(1);
    const once = { ...prima, cadenceMonths: null };
    expect(occurrenceDates(once, utc(2027, 1, 1), utc(2030, 1, 1))).toHaveLength(0);
  });
});

describe("buildOccurrences", () => {
  const base = { receipts: [], from: utc(2026, 12, 1), to: utc(2027, 1, 1) };

  it("is expected before its day and late 3+ days after", () => {
    const [early] = buildOccurrences({ ...base, schedules: [prima], signals: [], today: utc(2026, 12, 8) });
    expect(early.status).toBe("expected");
    expect(occurrenceLabel(early)).toBe("In 12 days");
    const [late] = buildOccurrences({ ...base, schedules: [prima], signals: [], today: utc(2026, 12, 24) });
    expect(late.status).toBe("late");
    expect(occurrenceLabel(late)).toBe("Late · 4 days");
  });

  it("suggests a landing from a transaction in the wallet within the window", () => {
    const signals = [tx("t1", stored(2026, 12, 19), 6_545_394, "savings")];
    const [o] = buildOccurrences({ ...base, schedules: [prima], signals, today: utc(2026, 12, 19) });
    expect(o.status).toBe("landed");
    expect(o.actual).toBe(6_545_394);
  });

  it("catches a prima paid well before its day, but not a salary", () => {
    // Real case: prima expected Dec 18 landed Dec 10 (8 days early).
    const early = tx("p1", stored(2026, 12, 12), 6_975_100, "savings");
    const [p] = buildOccurrences({ ...base, schedules: [prima], signals: [early], today: utc(2026, 12, 12) });
    expect(p.status).toBe("landed");
    const tooEarly = tx("p2", stored(2026, 11, 29), 6_975_100, "savings");
    expect(buildOccurrences({ ...base, schedules: [prima], signals: [tooEarly], today: utc(2026, 12, 1) })[0].status).toBe("expected");
    const earlySalary = tx("s1", stored(2026, 12, 3), 6_262_480, "daily");
    const salary = buildOccurrences({ ...base, schedules: [nomina], signals: [earlySalary], today: utc(2026, 12, 3) });
    expect(salary.find((o) => o.dueOn.getUTCDate() === 10)?.status).toBe("expected");
  });

  it("matches an account entry on the wallet's account, not a small or far one", () => {
    const entry: IncomeSignal = { id: "e1", source: "entry", date: stored(2026, 12, 22), amount: 6_500_000, walletId: null, accountId: "bancolombia" };
    const small = tx("t2", stored(2026, 12, 20), 100_000, "savings");
    const far = tx("t3", stored(2026, 12, 31), 6_550_000, "savings");
    const [o] = buildOccurrences({ ...base, schedules: [prima], signals: [small, far, entry], today: utc(2026, 12, 22) });
    expect(o.match?.id).toBe("e1");
  });

  it("uses each signal once and lets a receipt decide", () => {
    const signals = [tx("t1", stored(2026, 12, 10), 6_262_480, "daily")];
    const receipts = [{ scheduleId: "prima", dueOn: stored(2026, 12, 20), status: "SKIPPED" as const, amount: null }];
    const occ = buildOccurrences({ ...base, receipts, schedules: [prima, nomina], signals, today: utc(2026, 12, 21) });
    expect(occ.map((o) => o.status)).toEqual(["landed", "skipped"]);
  });
});

describe("split", () => {
  it("splits what landed by percent and leaves the rest free", () => {
    const { amounts, free } = splitAmounts(6_545_394, [{ percent: 20 }, { percent: 10 }, { percent: 10 }, { percent: 30 }]);
    expect(amounts).toEqual([1_309_079, 654_539, 654_539, 1_963_618]);
    expect(free).toBe(1_963_619);
  });

  it("validates the rules", () => {
    expect(rulesError([{ percent: 60, target: "a" }, { percent: 50, target: "b" }], 1_000)).toMatch(/100%/);
    expect(rulesError([{ percent: 10, target: null }], 1_000)).toMatch(/Pick/);
    expect(rulesError([{ percent: 10, target: "a" }, { percent: 10, target: "a" }], 1_000)).toMatch(/once/);
    expect(rulesError([{ percent: 0, target: "a" }], 1_000)).toMatch(/above 0/);
    expect(rulesError([{ percent: 100, target: "a" }], 1_000)).toBeNull();
  });

  it("keeps a payment's fixed amount whatever lands (ADR-092)", () => {
    const rules = [{ percent: 0, amount: 650_000 }, { percent: 10 }];
    expect(splitAmounts(6_975_100, rules)).toEqual({ amounts: [650_000, 697_510], free: 5_627_590 });
    expect(splitAmounts(5_000_000, rules)).toEqual({ amounts: [650_000, 500_000], free: 3_850_000 });
    expect(movedPercent(6_500_000, rules)).toBe(20);
    expect(freePercent(6_500_000, rules)).toBe(80);
  });

  it("validates payments and what they add up to", () => {
    const pay = (o: object = {}) => ({ percent: 0, target: null, payment: { name: "Prima mamá", amount: 650_000, categoryId: "fam", ...o } });
    expect(rulesError([pay(), pay({ name: "Prima Gilma" })], 6_975_100)).toBeNull();
    expect(rulesError([pay({ name: " " })], 6_975_100)).toMatch(/name/);
    expect(rulesError([pay({ categoryId: null })], 6_975_100)).toMatch(/category/);
    expect(rulesError([pay({ amount: 0 })], 6_975_100)).toMatch(/amount/);
    expect(rulesError([pay(), { percent: 95, target: "a" }], 6_975_100)).toMatch(/more than the income/);
  });
});

describe("declaredExpectedIncome and reminders", () => {
  it("counts only pending occurrences landing in spending wallets", () => {
    const occ = buildOccurrences({
      schedules: [prima, nomina],
      receipts: [],
      signals: [],
      from: utc(2026, 11, 25),
      to: utc(2026, 12, 25),
      today: utc(2026, 12, 8),
    });
    const flows = declaredExpectedIncome(occ, new Set(["daily"]), new Date(2026, 10, 25));
    expect(flows).toHaveLength(1);
    expect(flows[0]).toMatchObject({ name: "Nómina", amount: 6_262_480, status: "expected", source: "declared", dayInPeriod: 15 });
    expect(flows[0].expectedOn.getDate()).toBe(10);
  });

  it("reminds about a coming prima, and first about one that needs action", () => {
    const occ = buildOccurrences({
      schedules: [prima, nomina],
      receipts: [],
      signals: [],
      from: utc(2026, 12, 1),
      to: utc(2027, 1, 1),
      today: utc(2026, 12, 8),
    });
    expect(homeReminder(occ, () => true)).toBeNull();
    const late = buildOccurrences({ schedules: [nomina], receipts: [], signals: [], from: utc(2026, 12, 1), to: utc(2027, 1, 1), today: utc(2026, 12, 20) });
    expect(homeReminder(late, () => false)?.status).toBe("late");
    const salary = buildOccurrences({ schedules: [nomina], receipts: [], signals: [], from: utc(2026, 12, 1), to: utc(2027, 1, 1), today: utc(2026, 12, 8) });
    expect(homeReminder(salary, () => false)).toBeNull();
    expect(homeReminder(salary, () => true)).toBeNull();
  });
});

describe("comingInRows", () => {
  it("keeps monthly salaries to the next month but primas further out", () => {
    const occ = buildOccurrences({ schedules: [prima, nomina], receipts: [], signals: [], from: utc(2026, 12, 1), to: utc(2027, 7, 1), today: utc(2026, 12, 8) });
    const rows = comingInRows(occ, (id) => (id === "nomina" ? 1 : 6));
    expect(rows.map((o) => `${o.scheduleId}:${o.dueOn.toISOString().slice(0, 10)}`)).toEqual([
      "nomina:2026-12-10",
      "prima:2026-12-20",
      "prima:2027-06-20",
    ]);
  });

  it("leaves received and skipped ones to History", () => {
    const receipts = [
      { scheduleId: "prima", dueOn: new Date("2026-12-20T12:00:00Z"), status: "RECEIVED" as const, amount: 6_550_000 },
      { scheduleId: "nomina", dueOn: new Date("2026-12-10T12:00:00Z"), status: "SKIPPED" as const, amount: null },
    ];
    const occ = buildOccurrences({ schedules: [prima, nomina], receipts, signals: [], from: utc(2026, 12, 1), to: utc(2027, 7, 1), today: utc(2026, 12, 8) });
    const rows = comingInRows(occ, (id) => (id === "nomina" ? 1 : 6));
    expect(rows.map((o) => `${o.scheduleId}:${o.dueOn.toISOString().slice(0, 10)}`)).toEqual(["prima:2027-06-20"]);
  });
});

describe("history", () => {
  it("groups a split's moves per vault or wallet, counting entries", () => {
    const v = (targetId: string, amount: number) => ({ kind: "vault" as const, targetId, name: targetId, color: null, amount });
    const moves = groupMoves([v("december", 1_310_000), v("car", 350_000), v("car", 305_000), { ...v("inv", 500_000), kind: "wallet" }]);
    expect(moves.map((m) => [m.targetId, m.amount, m.parts])).toEqual([
      ["december", 1_310_000, 1],
      ["car", 655_000, 2],
      ["inv", 500_000, 1],
    ]);
  });

  it("names the undo by what it reverts", () => {
    expect(reopenLabel("received", 3)).toBe("Undo split");
    expect(reopenLabel("received", 0)).toBe("Undo received");
    expect(reopenLabel("skipped", 0)).toBe("Undo skip");
  });
});

describe("vault need and fill", () => {
  const base = { targetAmount: null, balance: 0, remaining: 0 };
  const day = (iso: string) => Date.parse(iso);
  it("measures each goal type", () => {
    const until = day("2027-06-18");
    expect(vaultNeed({ ...base, goalType: "FIXED_DEADLINE", remaining: 2_400_000.4 }, until)).toBe(2_400_000);
    expect(vaultNeed({ ...base, goalType: "OPEN_ENDED", targetAmount: 1_000_000, balance: 1_200_000 }, until)).toBe(0);
    expect(vaultNeed({ ...base, goalType: "OPEN_ENDED" }, until)).toBeNull();
    expect(vaultNeed({ ...base, goalType: "RECURRING", dues: [] }, until)).toBeNull();
  });
  it("sizes a recurring vault to what falls due before the income lands again", () => {
    const gifts = {
      ...base,
      goalType: "RECURRING" as const,
      balance: 400_000,
      dues: [
        { dueOn: day("2026-12-29"), amount: 700_000, cadenceMonths: 12 },
        { dueOn: day("2027-10-11"), amount: 500_000, cadenceMonths: 12 },
      ],
    };
    expect(vaultNeed(gifts, day("2027-06-18"))).toBe(300_000);
    // A monthly expense counts once per month inside the horizon, overdue included.
    expect(recurringNeed(0, [{ dueOn: day("2026-11-20"), amount: 100_000, cadenceMonths: 1 }], day("2027-01-10"))).toBe(200_000);
  });
  it("looks one cadence past the next arrival", () => {
    const today = day("2026-12-09");
    expect(splitHorizon(new Date("2026-06-18T12:00:00Z"), 6, today)).toBe(day("2027-06-18"));
    expect(splitHorizon(new Date("2026-01-10T12:00:00Z"), 1, today)).toBe(day("2027-01-10"));
    expect(splitHorizon(new Date("2026-12-20T12:00:00Z"), null, today)).toBe(day("2027-12-20"));
  });
  it("rounds the fill down, never moving more than the need", () => {
    expect(percentToCover(1_000_000, 6_500_000, 20)).toBe(15.38);
    expect(percentToCover(1_500_000, 6_500_000, 0)).toBe(23.07);
    expect(percentToCover(1_500_000, 6_000_000, 0)).toBe(25);
    expect(percentToCover(6_000_000, 6_500_000, 20)).toBe(80);
    expect(percentToCover(0, 6_500_000, 0)).toBeNull();
    expect(percentToCover(500_000, 0, 0)).toBeNull();
    expect(percentToCover(500_000, 6_500_000, 100)).toBeNull();
  });
});

describe("percent totals", () => {
  it("rounds away float noise", () => {
    expect(rulesTotal([{ percent: 23.1 }, { percent: 2.3 }])).toBe(25.4);
    expect(freePercent(1_000, [{ percent: 23.1 }, { percent: 2.3 }])).toBe(74.6);
  });
});

describe("marking received and the ledger", () => {
  const occ = (status: "expected" | "late", daysAway: number) =>
    ({ status, daysAway }) as Parameters<typeof canMarkReceived>[0];
  it("offers Mark received for expected income up to a month ahead", () => {
    expect(canMarkReceived(occ("expected", 8))).toBe(true);
    expect(canMarkReceived(occ("expected", 40))).toBe(false);
    expect(canMarkReceived(occ("late", -5))).toBe(false);
  });
  it("logs, updates or keeps the income transaction", () => {
    expect(ledgerEffect(null, 6_975_100)).toEqual({ kind: "create" });
    expect(ledgerEffect({ source: "transaction", amount: 6_262_480 }, 6_282_480)).toEqual({ kind: "update", from: 6_262_480 });
    expect(ledgerEffect({ source: "transaction", amount: 6_282_480 }, 6_282_480)).toEqual({ kind: "keep" });
    expect(ledgerEffect({ source: "entry", amount: 1 }, 6_282_480)).toEqual({ kind: "keep" });
  });
});
