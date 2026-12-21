import { describe, it, expect } from "vitest";
import { historySearchToken, pickHistoricalCategoryId, summarizeCounterpartyHistory } from "./category-history";

const UBER_RIDES = "UBER RIDES";

describe("historySearchToken", () => {
  it("takes the first letters of the first word", () => {
    expect(historySearchToken(UBER_RIDES)).toBe("UBER");
    expect(historySearchToken("*Rappi Turbo")).toBe("Rapp");
  });

  it("skips a payment processor's prefix", () => {
    expect(historySearchToken("DLO UBER*RIDES")).toBe("UBER");
  });

  it("is undefined without letters or digits", () => {
    expect(historySearchToken(" *- ")).toBeUndefined();
  });
});

describe("pickHistoricalCategoryId", () => {
  it("picks the most frequent category for the same counterparty", () => {
    const rows = [
      { note: "UBER*RIDES", appCategoryId: "going-out" },
      { note: "Uber", appCategoryId: "going-out" },
      { note: UBER_RIDES, appCategoryId: "car" },
    ];
    expect(pickHistoricalCategoryId(rows, UBER_RIDES)).toBe("going-out");
  });

  it("ignores other merchants that share the search token", () => {
    const rows = [
      { note: "UBER EATS", appCategoryId: "food" },
      { note: "UBER EATS", appCategoryId: "food" },
      { note: "UBERRIDES", appCategoryId: "going-out" },
    ];
    expect(pickHistoricalCategoryId(rows, UBER_RIDES)).toBe("going-out");
  });

  it("breaks a tie with the most recent row (rows come newest first)", () => {
    const rows = [
      { note: "Rappi", appCategoryId: "supermarket" },
      { note: "Rappi", appCategoryId: "going-out" },
    ];
    expect(pickHistoricalCategoryId(rows, "RAPPI")).toBe("supermarket");
  });

  it("is undefined with no matching history", () => {
    expect(pickHistoricalCategoryId([{ note: "Netflix", appCategoryId: "x" }], "UBER")).toBeUndefined();
    expect(pickHistoricalCategoryId([{ note: null, appCategoryId: "x" }], "UBER")).toBeUndefined();
  });
});

describe("summarizeCounterpartyHistory", () => {
  it("ranks categories by use and keeps processor-prefixed notes", () => {
    const rows = [
      { note: "DLO UBER*RIDES", appCategoryId: "going-out", tagNames: ["uber"] },
      { note: "UBER*RIDES", appCategoryId: "going-out", tagNames: ["uber"] },
      { note: UBER_RIDES, appCategoryId: "car", tagNames: [] },
    ];
    expect(summarizeCounterpartyHistory(rows, "DLO UBER*RIDES")).toEqual({
      categoryIds: ["going-out", "car"],
      tagNames: ["uber"],
    });
  });

  it("leaves out a tag used on fewer than half of the rows", () => {
    const rows = [
      { note: "Rappi", appCategoryId: "going-out", tagNames: ["trip"] },
      { note: "Rappi", appCategoryId: "going-out", tagNames: [] },
      { note: "Rappi", appCategoryId: "going-out", tagNames: [] },
    ];
    expect(summarizeCounterpartyHistory(rows, "RAPPI").tagNames).toEqual([]);
  });

  it("is empty without a matching row", () => {
    expect(summarizeCounterpartyHistory([{ note: "Netflix", appCategoryId: "x" }], "UBER")).toEqual({
      categoryIds: [],
      tagNames: [],
    });
  });
});
