// Attaching or pasting an image in the Advisor (ADR-087).

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fitWithin } from "@/lib/chat-image";
import { ChatInput } from "./chat-input";

const DATA_URL = "data:image/jpeg;base64,/9j/4AAQ";
const readChatImageMock = vi.fn();
vi.mock("@/lib/chat-image", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chat-image")>()),
  readChatImage: (...args: unknown[]) => readChatImageMock(...args),
}));

const FILE = new File(["x"], "statement.png", { type: "image/png" });
const onSend = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  readChatImageMock.mockResolvedValue(DATA_URL);
  render(<ChatInput onSend={onSend} disabled={false} />);
});

describe("ChatInput — images", () => {
  it("sends an image without text, then clears it", async () => {
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.upload(screen.getByLabelText("Image file"), FILE);
    await screen.findByAltText("Attached image");

    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(onSend).toHaveBeenCalledWith("", DATA_URL);
    expect(screen.queryByAltText("Attached image")).not.toBeInTheDocument();
  });

  it("takes a pasted image and sends it with the text", async () => {
    const textbox = screen.getByRole("textbox");
    fireEvent.paste(textbox, { clipboardData: { files: [FILE] } });
    await screen.findByAltText("Attached image");

    await userEvent.type(textbox, "paid with Nu{Enter}");

    expect(onSend).toHaveBeenCalledWith("paid with Nu", DATA_URL);
  });

  it("lets the image be removed", async () => {
    await userEvent.upload(screen.getByLabelText("Image file"), FILE);
    await userEvent.click(await screen.findByRole("button", { name: "Remove image" }));

    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("says so when the image can't be read", async () => {
    readChatImageMock.mockRejectedValue(new Error("decode"));
    await userEvent.upload(screen.getByLabelText("Image file"), FILE);

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't read that image");
  });
});

describe("fitWithin", () => {
  it("shrinks the long side and never enlarges", () => {
    expect(fitWithin(1179, 2556)).toEqual({ width: 723, height: 1568 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
