// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { chatMessage: { findMany: vi.fn().mockResolvedValue([]) } },
}));

const saveMessageMock = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/actions/chat", () => ({
  saveMessage: (...args: unknown[]) => saveMessageMock(...args),
}));

const runAgentTurnMock = vi.fn();
vi.mock("@/lib/agent/run-agent-turn", () => ({
  runAgentTurn: (...args: unknown[]) => runAgentTurnMock(...args),
}));

const notifyMock = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/agent/notify-web-arrival", () => ({
  notifyWebArrival: (...args: unknown[]) => notifyMock(...args),
}));

import { runTurnForWeb } from "./deliver-to-web";

const IMAGE = { base64: "/9j/4AAQ", mediaType: "image/jpeg" as const };

beforeEach(() => {
  vi.clearAllMocks();
  runAgentTurnMock.mockResolvedValue({ text: "Drafted 3 purchases.", proposals: [] });
});

describe("runTurnForWeb", () => {
  it("runs a forced turn on the channel whose cards come back in the chat", async () => {
    await runTurnForWeb({ text: "Compra $45.000" });

    expect(runAgentTurnMock).toHaveBeenCalledWith({
      messages: [{ role: "user", content: "Compra $45.000" }],
      channel: "shortcut",
      forceInitialToolUse: true,
    });
  });

  it("stores the question and the reply as coming from the Shortcut, then sends the notice", async () => {
    await runTurnForWeb({ text: "Compra $45.000" });

    expect(saveMessageMock.mock.calls).toEqual([
      ["user", "Compra $45.000", "shortcut"],
      ["assistant", "Drafted 3 purchases.", "shortcut"],
    ]);
    expect(notifyMock).toHaveBeenCalledWith({ text: "Drafted 3 purchases.", proposals: [] });
  });

  it("sends the image to the model but stores only a placeholder", async () => {
    await runTurnForWeb({ image: IMAGE });

    const [{ messages }] = runAgentTurnMock.mock.calls[0];
    expect(messages[0].content[0].source.data).toBe(IMAGE.base64);
    expect(saveMessageMock).toHaveBeenCalledWith("user", "📸 [image]", "shortcut");
    expect(JSON.stringify(saveMessageMock.mock.calls)).not.toContain(IMAGE.base64);
  });
});
