// @vitest-environment node

import { describe, expect, it } from "vitest";
import { placeProposalsInHistory } from "./chat-history";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 19, 12, minute));
const user = (id: string, minute: number) => ({ id, role: "user", createdAt: at(minute) });
const reply = (id: string, minute: number) => ({ id, role: "assistant", createdAt: at(minute) });
const card = (id: string, minute: number) => ({ id, createdAt: at(minute) });

const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe("placeProposalsInHistory", () => {
  it("puts a card after its turn's reply, which is saved later than the card", () => {
    const messages = [user("u1", 0), reply("a1", 2), user("u2", 5), reply("a2", 6)];
    expect(ids(placeProposalsInHistory(messages, [card("p1", 1)]))).toEqual([
      "u1", "a1", "p1", "u2", "a2",
    ]);
  });

  it("puts a card from a turn without text before the next question", () => {
    const messages = [user("u1", 0), user("u2", 5), reply("a2", 6)];
    expect(ids(placeProposalsInHistory(messages, [card("p1", 1)]))).toEqual([
      "u1", "p1", "u2", "a2",
    ]);
  });

  it("keeps several cards of one turn in order", () => {
    const messages = [user("u1", 0), reply("a1", 3)];
    expect(ids(placeProposalsInHistory(messages, [card("p1", 1), card("p2", 2)]))).toEqual([
      "u1", "a1", "p1", "p2",
    ]);
  });

  it("puts a card newer than every message last, also with no messages", () => {
    expect(ids(placeProposalsInHistory([user("u1", 0)], [card("p1", 1)]))).toEqual(["u1", "p1"]);
    expect(ids(placeProposalsInHistory([], [card("p1", 1)]))).toEqual(["p1"]);
  });
});
