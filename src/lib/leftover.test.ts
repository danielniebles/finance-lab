import { describe, expect, it } from "vitest";
import { movableNow, reserveFrom, spare } from "./leftover";

describe("reserveFrom", () => {
  it("keeps the second-highest of past months, so one bad month doesn't decide it", () => {
    expect(reserveFrom([168_000, 0, 269_000, 57_000, 204_115, 132_000])).toBe(204_115);
  });
  it("can't tell with under three months", () => {
    expect(reserveFrom([100_000, 90_000])).toBeNull();
  });
});

describe("movableNow", () => {
  const input = { daysLeft: 3, balance: 788_450, committed: 0, reserve: 204_115 };
  it("is what's above the reserve and what's still to pay, in whole steps", () => {
    expect(movableNow(input)).toBe(550_000);
    expect(movableNow({ ...input, committed: 100_000 })).toBe(450_000);
  });
  it("is nothing before the last week, without history, or when the money is needed", () => {
    expect(movableNow({ ...input, daysLeft: 8 })).toBe(0);
    expect(movableNow({ ...input, daysLeft: 7 })).toBe(550_000);
    expect(movableNow({ ...input, reserve: null })).toBe(0);
    expect(movableNow({ ...input, balance: -50_000 })).toBe(0);
  });
  it("follows the reserve the user sets", () => {
    expect(spare(788_450, 0, 288_450)).toBe(500_000);
  });
});
