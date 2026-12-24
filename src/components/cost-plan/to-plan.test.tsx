import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CostCandidate } from "@/lib/cost-candidates";
import type { PlanReview } from "./to-plan";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/lib/actions/cost-plan", () => ({ saveCostPlan: save, putBackCost: vi.fn(), undoCostPlan: vi.fn() }));

import { CostsSection } from "./costs-section";

const cost = (name: string): CostCandidate => ({
  key: `yearly:${name}`, name, categoryId: "c", category: "C", amount: 100_000, everyMonths: 12, nextOn: new Date("2027-06-10T12:00:00Z"), inBudget: false, monthly: 8_333, suggested: { to: "vault:car" },
});
const review = {
  plan: { costs: [], payments: [], vaults: [{ id: "car", name: "Car expenses", balance: 0 }], primas: [], savings: null },
  toPlan: [cost("Tax"), cost("Bike"), cost("Party")],
  leftOut: [],
  budgets: {},
  plannedToSave: 0,
} as unknown as PlanReview;

const open = () => render(<CostsSection review={review} today={new Date("2026-12-23T00:00:00Z")} />);

describe("To plan", () => {
  beforeEach(() => save.mockReset().mockResolvedValue({ undo: [] }));

  it("opens with nothing chosen and nothing to save", () => {
    open();
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    expect(screen.queryByText("What changes")).toBeNull();
  });

  it("saves only the cost that was chosen", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Use Car expenses for Bike" }));
    expect(screen.getByText("1 chosen. The other 2 stay here.")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save 1 change" })));
    expect(save).toHaveBeenCalledExactlyOnceWith({ "yearly:Bike": { to: "vault:car" } });
  });

  it("takes every suggestion at once, and clears them", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Use all suggestions" }));
    expect(screen.getByRole("button", { name: "Save 3 changes" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });
});
