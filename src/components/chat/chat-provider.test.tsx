// Cards, waiting or answered, come back when the chat loads (ADR-086).

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatMessages } from "./chat-messages";
import { ChatProvider, useChat } from "./chat-provider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const getChatHistoryMock = vi.fn();
vi.mock("@/lib/actions/chat", () => ({
  getChatHistory: () => getChatHistoryMock(),
  clearHistory: vi.fn(),
}));

const TITLE = "Pay $ 1.160.000 from Skin Care";

const RESTORED = {
  id: "prop-1",
  action: "propose_pay_from_vault",
  params: {},
  title: TITLE,
  fields: [{ label: "Top up", value: "$ 462.490" }],
  reasoning: "",
  choices: [],
  status: "pending",
  createdAt: new Date("2026-12-19T12:01:00Z"),
};

const MESSAGES = [
  { id: "u1", role: "user", content: "I spent on Botox", createdAt: new Date("2026-12-19T12:00:00Z") },
  { id: "a1", role: "assistant", content: "Drafted it", createdAt: new Date("2026-12-19T12:02:00Z") },
];

function Chat() {
  const { items, isLoading, sendMessage } = useChat();
  return (
    <>
      <ChatMessages items={items} isLoading={isLoading} />
      <button onClick={() => sendMessage("again")}>Send</button>
    </>
  );
}

const renderChat = () =>
  render(
    <ChatProvider>
      <Chat />
    </ChatProvider>,
  );

const originalFetch = global.fetch;
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  global.fetch = fetchMock;
  getChatHistoryMock.mockResolvedValue({ messages: MESSAGES, proposals: [RESTORED] });
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe("ChatProvider — restored cards", () => {
  it("shows the pending card after its reply, with its fields", async () => {
    renderChat();

    const title = await screen.findByText(TITLE);
    const reply = screen.getByText("Drafted it");
    expect(reply.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText("$ 462.490")).toBeInTheDocument();
  });

  it("dismisses a restored card in the database, by its proposal id", async () => {
    fetchMock.mockResolvedValue({ json: async () => ({ ok: true, message: "Dismissed" }) });
    renderChat();

    await userEvent.click(await screen.findByRole("button", { name: "Dismiss" }));

    await waitFor(() => expect(screen.getByText("Dismissed")).toBeInTheDocument());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      proposalId: "prop-1",
      choiceId: "dismiss",
    });
  });

  it("marks the card an approved undo reversed", async () => {
    const undo = {
      ...RESTORED, id: "prop-2", title: "Undo: pay", action: "propose_undo_last",
      params: { targetProposalId: "prop-1" }, createdAt: new Date("2026-12-19T12:03:00Z"),
    };
    getChatHistoryMock.mockResolvedValue({
      messages: MESSAGES,
      proposals: [{ ...RESTORED, status: "approved" }, undo],
    });
    fetchMock.mockResolvedValue({ json: async () => ({ ok: true, message: "Approved" }) });
    renderChat();

    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));

    expect(await screen.findByText("Approved, then undone")).toBeInTheDocument();
    expect(screen.getByText("Approved")).toBeInTheDocument();
  });

  it("shows a card once when it arrives both restored and live", async () => {
    const event = { type: "proposal", proposalId: "prop-1", action: "x", label: TITLE, fields: [] };
    fetchMock.mockResolvedValue(
      new Response(
        `${JSON.stringify(event)}\n${JSON.stringify({ type: "text", delta: "Second reply" })}\n`,
      ),
    );
    renderChat();
    await screen.findByText(TITLE);

    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await screen.findByText("Second reply");
    expect(screen.getAllByText(TITLE)).toHaveLength(1);
  });

  it("updates a card on screen in place when a turn changes it (ADR-090)", async () => {
    const event = {
      type: "proposal", proposalId: "prop-1", action: "propose_pay_from_vault", label: TITLE,
      fields: [{ label: "Top up", value: "$ 100.000" }],
    };
    fetchMock.mockResolvedValue(
      new Response(`${JSON.stringify(event)}\n${JSON.stringify({ type: "text", delta: "Changed it" })}\n`),
    );
    renderChat();
    await screen.findByText("$ 462.490");

    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await screen.findByText("Changed it");
    expect(screen.getByText("$ 100.000")).toBeInTheDocument();
    expect(screen.queryByText("$ 462.490")).not.toBeInTheDocument();
    expect(screen.getAllByText(TITLE)).toHaveLength(1);
  });
});
