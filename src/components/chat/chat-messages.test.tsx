import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ChatMessages } from "./chat-messages";
import type { Message, ProposalEvent } from "./chat-provider";

vi.mock("./action-card", () => ({ ActionCard: () => null }));

const scrollIntoView = vi.fn();
const original = Element.prototype.scrollIntoView;

const hello: Message = { id: "1", role: "user", content: "Hello", createdAt: new Date() };
const reply: Message = { id: "2", role: "assistant", content: "Hi", createdAt: new Date() };

beforeEach(() => {
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  Element.prototype.scrollIntoView = original;
});

describe("ChatMessages", () => {
  it("opens the stored conversation at its end, then glides to new messages", () => {
    const { rerender } = render(<ChatMessages items={[]} isLoading={false} />);
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender(<ChatMessages items={[hello]} isLoading={false} />);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: "instant" });

    rerender(<ChatMessages items={[hello, reply]} isLoading={false} />);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: "smooth" });
  });

  it("stays put when an older card is answered", () => {
    const card: ProposalEvent = {
      id: "c", type: "proposal", action: "x", params: {}, label: "Pay", fields: [], status: "pending",
    };
    const { rerender } = render(<ChatMessages items={[card, hello]} isLoading={false} />);
    scrollIntoView.mockReset();

    rerender(<ChatMessages items={[{ ...card, status: "approved" }, hello]} isLoading={false} />);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("shows the header with and without messages", () => {
    const header = <h1>Advisor</h1>;
    const { rerender } = render(<ChatMessages items={[]} isLoading={false} header={header} />);
    expect(screen.getByRole("heading", { name: "Advisor" })).toBeInTheDocument();

    rerender(<ChatMessages items={[hello]} isLoading={false} header={header} />);
    expect(screen.getByRole("heading", { name: "Advisor" })).toBeInTheDocument();
  });
});
