import { describe, expect, it } from "vitest";
import {
  averagePerDay,
  computeSafeToSpend,
  essentialsStillBudgeted,
  savingsPlan,
  needsCoverUntilIncome,
  daysUntil,
  namesSummary,
  paidFromWallet,
  safeToSpendState,
  shortDayLabel,
  type Commitment,
} from "./safe-to-spend-display";

const names = new Map([
  ["daily", "Daily"],
  ["inv", "Investments"],
]);

function c(kind: Commitment["kind"], name: string, amount: number, paymentWallets: (string | null)[] = []): Commitment {
  return { kind, name, amount, paymentWallets };
}

describe("paidFromWallet", () => {
  it("is null without history", () => {
    expect(paidFromWallet([])).toBeNull();
    expect(paidFromWallet([null, null])).toBeNull();
  });
  it("takes the majority of the last 3 payments", () => {
    expect(paidFromWallet(["daily", "inv", "inv", "daily", "daily"])).toBe("inv");
  });
  it("one exception doesn't flip it", () => {
    expect(paidFromWallet(["daily", "inv", "inv"])).toBe("inv");
  });
  it("breaks a tie with the most recent", () => {
    expect(paidFromWallet(["daily", "inv"])).toBe("daily");
  });
  it("skips unknown wallets", () => {
    expect(paidFromWallet([null, "inv"])).toBe("inv");
  });
});

describe("daysUntil", () => {
  it("counts today, not payday", () => {
    expect(daysUntil(new Date(2026, 11, 7, 15), new Date(2026, 11, 25))).toBe(18);
  });
  it("is at least 1", () => {
    expect(daysUntil(new Date(2026, 11, 25), new Date(2026, 11, 25))).toBe(1);
  });
});

describe("safeToSpendState", () => {
  it("is short below zero", () => expect(safeToSpendState(-1, -1, 10)).toBe("short"));
  it("is tight under the usual pace", () => expect(safeToSpendState(100, 9, 10)).toBe("tight"));
  it("is comfortable at or above it, or with no history", () => {
    expect(safeToSpendState(100, 10, 10)).toBe("comfortable");
    expect(safeToSpendState(100, 1, null)).toBe("comfortable");
  });
});

describe("computeSafeToSpend", () => {
  const base = {
    spendingWallets: [{ id: "daily", name: "Daily", balance: 2_983_667 }],
    walletNames: names,
    today: new Date(2026, 11, 7),
    periodEnd: new Date(2026, 11, 25),
    usualDailySpend: 62_000,
  };

  it("matches the mockup figures", () => {
    const r = computeSafeToSpend({
      ...base,
      commitments: [
        c("bill", "Internet", 612_400),
        c("installment", "Cuotas", 845_300, ["daily"]),
        c("vault", "Car", 538_400),
        c("recurring", "Tecnomecánica", 120_000),
      ],
    });
    expect(r.committed).toBe(2_116_100);
    expect(r.safe).toBe(867_567);
    expect(r.daysLeft).toBe(18);
    expect(Math.round(r.perDay)).toBe(48_198);
    expect(r.state).toBe("tight");
    expect(r.runsOutOn).toEqual(new Date(Date.UTC(2026, 11, 20)));
    expect(r.groups.map((g) => g.kind)).toEqual(["bill", "installment", "vault", "recurring"]);
  });

  it("leaves out what another wallet pays and reports it", () => {
    const r = computeSafeToSpend({
      ...base,
      commitments: [c("bill", "Admin", 400_000, ["inv", "inv", "daily"]), c("bill", "Gas", 100_000, ["daily"])],
    });
    expect(r.committed).toBe(100_000);
    expect(r.notCounted).toEqual([{ label: "Paid from Investments", total: 400_000, names: ["Admin"] }]);
  });

  it("ignores zero amounts and has no run-out date when it lasts", () => {
    const r = computeSafeToSpend({ ...base, usualDailySpend: 1_000, commitments: [c("vault", "Done", 0)] });
    expect(r.groups).toEqual([]);
    expect(r.runsOutOn).toBeNull();
    expect(r.state).toBe("comfortable");
  });

  it("is short when commitments exceed the base", () => {
    const r = computeSafeToSpend({ ...base, commitments: [c("installment", "Big", 3_296_067)] });
    expect(r.safe).toBe(-312_400);
    expect(r.state).toBe("short");
    expect(r.runsOutOn).toBeNull();
  });
});

describe("helpers", () => {
  it("averagePerDay", () => {
    expect(averagePerDay(900, 90)).toBe(10);
    expect(averagePerDay(900, 0)).toBeNull();
  });
  it("namesSummary", () => {
    expect(namesSummary(["a", "b", "c"])).toBe("a, b, c");
    expect(namesSummary(["a", "b", "c", "d", "e"])).toBe("a, b +3");
  });
});

describe("shortDayLabel", () => {
  it("formats a local day", () => expect(shortDayLabel(new Date(2026, 11, 21))).toBe("Dec 21"));
});

describe("ADR-068 additions", () => {
  const base = {
    spendingWallets: [{ id: "daily", name: "Daily", balance: -476_079 }],
    walletNames: names,
    today: new Date(2026, 11, 7),
    periodEnd: new Date(2026, 11, 25),
    usualDailySpend: 38_000,
  };
  const nomina = {
    key: "nómina",
    name: "Nómina",
    amount: 6_262_480,
    dayInPeriod: 15,
    expectedOn: new Date(2026, 11, 10),
    status: "expected" as const,
  };

  it("adds expected income, keeps leisure vaults optional and debtors out", () => {
    const r = computeSafeToSpend({
      ...base,
      expectedIncome: [nomina],
      optional: [{ name: "December", amount: 750_000 }, { name: "Done", amount: 0 }],
      commitments: [
        c("bill", "Mom", 2_624_000),
        c("installment", "Lindemann", 1_181_963),
        c("installment", "Arriendo", 284_769, ["daily"]),
        c("essential", "Pets", 542_764),
        c("card", "Falabella", 575_071),
      ].map((x) => (x.name === "Arriendo" ? { ...x, forDebtor: true } : x)),
    });
    expect(r.incomingTotal).toBe(6_262_480);
    expect(r.safe).toBe(862_603);
    expect(r.state).toBe("comfortable");
    expect(r.optional).toEqual([{ name: "December", amount: 750_000 }]);
    expect(r.notCounted).toEqual([{ label: "For debtors", total: 284_769, names: ["Arriendo"] }]);
    expect(r.groups.map((g) => g.kind)).toEqual(["bill", "installment", "essential", "card"]);
    expect(r.savings).toBeNull();
    expect(needsCoverUntilIncome(r)).toBe(true);
  });

  it("late income stops counting and sets the state", () => {
    const r = computeSafeToSpend({ ...base, expectedIncome: [{ ...nomina, status: "late" }], commitments: [] });
    expect(r.incomingTotal).toBe(0);
    expect(r.lateIncome).toHaveLength(1);
    expect(r.state).toBe("income-late");
    expect(needsCoverUntilIncome(r)).toBe(false);
  });

  it("essentialsStillBudgeted nets the block: overspend eats what others have left", () => {
    expect(
      essentialsStillBudgeted([
        { category: "Supermarket", budget: 1_200_000, spent: 1_312_415 },
        { category: "Pets", budget: 500_000, spent: 140_200 },
        { category: "Pharmacy", budget: 48_000, spent: 0 },
      ]).map((x) => [x.name, x.amount]),
    ).toEqual([["Pets, Pharmacy", 295_385]]);
    expect(
      essentialsStillBudgeted([
        { category: "Supermarket", budget: 1_200_000, spent: 1_689_815 },
        { category: "Pets", budget: 500_000, spent: 272_236 },
      ]),
    ).toEqual([]);
  });

  it("holds back the planned saving not moved yet, counting expected income", () => {
    const plan = { incomeReceived: 6_975_100, budget: 12_539_100, savedSoFar: 300_000 };
    expect(savingsPlan(plan, 6_332_800)).toMatchObject({ income: 13_307_900, planned: 768_800, hold: 468_800 });
    expect(savingsPlan({ ...plan, savedSoFar: 900_000 }, 6_332_800).hold).toBe(0);
    const r = computeSafeToSpend({ ...base, expectedIncome: [nomina], commitments: [], plan });
    expect(r.groups).toEqual([{ kind: "savings", total: r.savings!.hold, names: ["Income − budget"] }]);
    expect(r.safe).toBe(r.base + r.incomingTotal - r.savings!.hold);
  });
});
