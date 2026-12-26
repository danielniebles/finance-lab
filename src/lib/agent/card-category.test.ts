// @vitest-environment node
// set_card_category changes the card already up instead of drafting a second one (ADR-090).

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    pendingProposal: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/queries/expenses", () => ({ getCategories: vi.fn() }));
vi.mock("@/lib/queries/tags", () => ({ getTags: vi.fn(), getTagsByNames: vi.fn() }));
vi.mock("./apply-proposal-edit", () => ({ applyProposalEdit: vi.fn() }));

import { db } from "@/lib/db";
import { getCategories } from "@/lib/queries/expenses";
import { getTags, getTagsByNames } from "@/lib/queries/tags";
import { applyProposalEdit } from "./apply-proposal-edit";
import { setCardCategory, withCategoryOption } from "./card-category";
import type { EditableField } from "./types";

const CAR = { id: "car", name: "Car" };
const GOING_OUT = { id: "going-out", name: "Going Out" };
const OTHER = { id: "__other__", label: "Other…" };

const EDITABLE: EditableField[] = [
  { field: "appCategoryId", label: "Category", selectedId: "car", options: [{ id: "car", label: "Car" }, OTHER] },
];
const AMOUNT = { label: "Amount", value: "-$ 100" };
const CARD = {
  id: "card-1",
  action: "propose_add_transaction",
  status: "pending",
  editable: EDITABLE,
  params: { amount: -100, tagNames: [] },
  fields: [AMOUNT],
};
const TAGS = [
  { id: "t1", name: "restaurants", color: null, defaultAppCategoryId: "going-out" },
  { id: "t2", name: "trip", color: null, defaultAppCategoryId: null },
];
const savedCard = () => vi.mocked(db.pendingProposal.update).mock.calls[0][0].data;
const DESCRIPTOR = { id: "card-1", action: "propose_add_transaction", params: {}, title: "t", fields: [], reasoning: "", choices: [] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCategories).mockResolvedValue([CAR, GOING_OUT] as never);
  vi.mocked(getTags).mockResolvedValue(TAGS);
  vi.mocked(getTagsByNames).mockImplementation(async (names) => TAGS.filter((t) => names.includes(t.name)));
  vi.mocked(db.pendingProposal.findFirst).mockResolvedValue(CARD as never);
  vi.mocked(applyProposalEdit).mockResolvedValue({ ok: true, descriptor: DESCRIPTOR });
});

describe("withCategoryOption", () => {
  it("adds a missing category before Other…", () => {
    const [field] = withCategoryOption(EDITABLE, { id: "going-out", label: "Going Out" });
    expect(field.options.map((o) => o.id)).toEqual(["car", "going-out", "__other__"]);
  });

  it("leaves a shortlist that already has it", () => {
    const [field] = withCategoryOption(EDITABLE, { id: "car", label: "Car" });
    expect(field.options).toEqual(EDITABLE[0].options);
  });
});

describe("setCardCategory", () => {
  it("changes the newest pending transaction card, adding the category to its shortlist", async () => {
    const result = await setCardCategory({ appCategoryName: "going out" });

    expect(db.pendingProposal.findFirst).toHaveBeenCalledWith({
      where: { action: "propose_add_transaction", status: "pending" },
      orderBy: { createdAt: "desc" },
    });
    const saved = vi.mocked(db.pendingProposal.update).mock.calls[0][0].data.editable as unknown as EditableField[];
    expect(saved[0].options.map((o) => o.id)).toEqual(["car", "going-out", "__other__"]);
    expect(applyProposalEdit).toHaveBeenCalledWith("card-1", "appCategoryId", "going-out");
    expect(result).toEqual({ ok: true, descriptor: DESCRIPTOR, categoryName: "Going Out", tagNames: [] });
    expect(savedCard()).not.toHaveProperty("params");
  });

  it("targets the card named by proposalId", async () => {
    vi.mocked(db.pendingProposal.findUnique).mockResolvedValue(CARD as never);

    await setCardCategory({ appCategoryName: "Car", proposalId: "card-1" });

    expect(db.pendingProposal.findUnique).toHaveBeenCalledWith({ where: { id: "card-1" } });
    expect(applyProposalEdit).toHaveBeenCalledWith("card-1", "appCategoryId", "car");
  });

  it("takes a hashtag's default category and puts the tag on the card", async () => {
    const result = await setCardCategory({ tags: ["Restaurants"] });

    expect(savedCard().params).toEqual({ amount: -100, tagNames: ["restaurants"] });
    expect(savedCard().fields).toEqual([AMOUNT, { label: "Tags", value: "#restaurants" }]);
    expect(applyProposalEdit).toHaveBeenCalledWith("card-1", "appCategoryId", "going-out");
    expect(result).toMatchObject({ ok: true, categoryName: "Going Out", tagNames: ["restaurants"] });
  });

  it("keeps the card's category for a tag without a default one", async () => {
    await setCardCategory({ tags: ["trip"] });

    expect(savedCard().params).toEqual({ amount: -100, tagNames: ["trip"] });
    expect(applyProposalEdit).toHaveBeenCalledWith("card-1", "appCategoryId", "car");
  });

  it("changes nothing for a misspelled tag, and lists the real ones", async () => {
    const result = await setCardCategory({ tags: ["restarurants"], appCategoryName: "Restaurants" });

    expect(result).toEqual({ ok: false, message: expect.stringContaining("#restaurants") });
    expect(db.pendingProposal.update).not.toHaveBeenCalled();
  });

  it("doesn't tag a card whose transaction already exists", async () => {
    vi.mocked(db.pendingProposal.findFirst).mockResolvedValue({ ...CARD, status: "approved" } as never);

    expect((await setCardCategory({ tags: ["restaurants"] })).ok).toBe(false);
    expect(db.pendingProposal.update).not.toHaveBeenCalled();
  });

  it("asks back when no category has that name", async () => {
    const result = await setCardCategory({ appCategoryName: "Rides" });

    expect(result.ok).toBe(false);
    expect(applyProposalEdit).not.toHaveBeenCalled();
  });

  it("says so when no card is waiting", async () => {
    vi.mocked(db.pendingProposal.findFirst).mockResolvedValue(null);

    const result = await setCardCategory({ appCategoryName: "Going Out" });

    expect(result).toEqual({ ok: false, message: expect.stringContaining("no transaction card") });
  });

  it("passes on an edit the card refuses", async () => {
    vi.mocked(applyProposalEdit).mockResolvedValue({ ok: false, message: "Proposal is already approved." });

    const result = await setCardCategory({ appCategoryName: "Car" });

    expect(result).toEqual({ ok: false, message: "Proposal is already approved." });
  });
});
