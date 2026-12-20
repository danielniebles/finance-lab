// What arrives from outside shows up in the open chat (ADR-087).

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { ChatProvider, useChat } from "./chat-provider";
import { ChatMessages } from "./chat-messages";
import { appendArrivals, applyStoredAnswers, isAwaitingReply } from "./use-chat-sync";
import type { ProposalStatus } from "@/lib/agent/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const getChatHistoryMock = vi.fn();
vi.mock("@/lib/actions/chat", () => ({
  getChatHistory: () => getChatHistoryMock(),
  clearHistory: vi.fn(),
}));

const at = (minute: number) => new Date(Date.UTC(2026, 11, 19, 12, minute));
const row = (id: string, role: "user" | "assistant", minute: number, channel: string | null) => ({
  id,
  role,
  content: `text ${id}`,
  createdAt: at(minute),
  channel,
});
const card = (id: string, minute: number, status: ProposalStatus = "pending") => ({
  id,
  action: "x",
  params: {},
  title: `Card ${id}`,
  fields: [],
  reasoning: "",
  choices: [],
  status,
  createdAt: at(minute),
});

describe("appendArrivals", () => {
  it("adds outside messages with their card, after the reply", () => {
    const shown = [row("local", "user", 0, null)];
    const result = appendArrivals(
      shown,
      [row("db-1", "user", 0, null), row("s1", "user", 1, "shortcut"), row("s2", "assistant", 3, "shortcut")],
      [card("p1", 2)],
    );
    expect(result.map((item) => item.id)).toEqual(["local", "s1", "s2", "p1"]);
  });

  it("returns the same list when nothing is new, live cards included", () => {
    const live = {
      id: "local-card", type: "proposal" as const, action: "x", params: {}, label: "", fields: [],
      proposalId: "p1", status: "pending" as const,
    };
    const shown = [row("s1", "user", 1, "telegram"), live];
    expect(appendArrivals(shown, [row("s1", "user", 1, "telegram")], [card("p1", 2)])).toBe(shown);
  });
});

describe("applyStoredAnswers", () => {
  const live = (status: ProposalStatus) => ({
    id: "local-card", type: "proposal" as const, action: "x", params: {}, label: "", fields: [],
    proposalId: "p1", status,
  });

  it("shows an answer given on another device", () => {
    expect(applyStoredAnswers([live("pending")], [card("p1", 2, "approved")])).toEqual([live("approved")]);
  });

  it("keeps the answer given here over a stored pending one", () => {
    const shown = [live("approved")];
    expect(applyStoredAnswers(shown, [card("p1", 2)])).toBe(shown);
  });
});

describe("isAwaitingReply", () => {
  const question = row("s1", "user", 1, "shortcut");

  it("waits only for a recent outside message with no reply or card yet", () => {
    expect(isAwaitingReply([question], [], at(2))).toBe(true);
    expect(isAwaitingReply([question], [card("p1", 2)], at(2))).toBe(false);
    expect(isAwaitingReply([question, row("s2", "assistant", 2, "shortcut")], [], at(2))).toBe(false);
    expect(isAwaitingReply([question], [], at(10))).toBe(false);
    expect(isAwaitingReply([row("u", "user", 1, null)], [], at(2))).toBe(false);
    expect(isAwaitingReply([], [])).toBe(false);
  });
});

function Chat() {
  const { items, isLoading } = useChat();
  return <ChatMessages items={items} isLoading={isLoading} />;
}

describe("useChatSync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  const returnToApp = () => act(async () => document.dispatchEvent(new Event("visibilitychange")));

  it("shows what arrived when the app comes back to the front", async () => {
    const before = [row("u1", "user", 0, null)];
    getChatHistoryMock.mockResolvedValueOnce({ messages: before, proposals: [] });
    render(<ChatProvider><Chat /></ChatProvider>);
    await screen.findByText("text u1");

    getChatHistoryMock.mockResolvedValueOnce({
      messages: [...before, row("s1", "user", 1, "shortcut"), row("s2", "assistant", 3, "shortcut")],
      proposals: [card("p1", 2)],
    });
    await returnToApp();

    await waitFor(() => expect(screen.getByText("Card p1")).toBeInTheDocument());
    expect(screen.getByText("text s2")).toBeInTheDocument();
    expect(screen.getAllByText("text u1")).toHaveLength(1);
  });

  it("keeps the chat when the check fails", async () => {
    getChatHistoryMock.mockResolvedValueOnce({ messages: [row("u1", "user", 0, null)], proposals: [] });
    render(<ChatProvider><Chat /></ChatProvider>);
    await screen.findByText("text u1");

    getChatHistoryMock.mockRejectedValueOnce(new Error("offline"));
    await returnToApp();

    expect(screen.getByText("text u1")).toBeInTheDocument();
  });
});
