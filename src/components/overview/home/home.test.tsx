// Covers the balance card's helpers, including the walletHref regression the
// old accounts-card test guarded (a wallet link missing `view=ledger`).
import { describe, expect, it } from "vitest";
import type { AccountWithWallets, WalletBalance } from "@/lib/queries/wallets";
import { allocationSlices, liquidityTone, walletHref } from "./balance-card";

function wallet(o: Partial<WalletBalance> = {}): WalletBalance {
  return { id: "w1", name: "Debit/daily", color: null, sortOrder: 0, isSavings: false, includeInAvailable: true, isSpending: false, balance: 100, ...o };
}

function account(o: Partial<AccountWithWallets> = {}): AccountWithWallets {
  const wallets = o.wallets ?? [wallet()];
  return {
    id: "a1",
    name: "Bancolombia",
    accountType: "BANK",
    color: "#eab308",
    includeInOverviewTotal: true,
    balance: wallets.reduce((s, w) => s + w.balance, 0),
    wallets,
    ...o,
  } as AccountWithWallets;
}

describe("walletHref", () => {
  it("opens the ledger filtered by wallet", () => {
    expect(walletHref("w 1")).toBe("/expenses?view=ledger&walletId=w%201");
  });
});

describe("allocationSlices", () => {
  it("uses included accounts, positive balances, biggest first", () => {
    const slices = allocationSlices([
      account({ wallets: [wallet({ id: "a", balance: 10 }), wallet({ id: "b", name: "inv", balance: 30 }), wallet({ id: "c", balance: -5 })] }),
      account({ id: "x", includeInOverviewTotal: false, wallets: [wallet({ id: "z", balance: 999 })] }),
    ]);
    expect(slices.map((s) => s.id)).toEqual(["b", "a"]);
  });
});

describe("liquidityTone", () => {
  it("matches the old pill thresholds", () => {
    expect(liquidityTone(3.8).tone).toBe("danger");
    expect(liquidityTone(40).tone).toBe("caution");
    expect(liquidityTone(70).tone).toBe("positive");
  });
});
