// @vitest-environment node
//
// A turn's card is stored with the fields it shows (ADR-086), so a reload can
// rebuild it from the row alone.

import { expect, it, vi } from "vitest";

const createMessageMock = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: createMessageMock };
  },
}));

vi.mock("@/lib/db", () => ({
  db: { pendingProposal: { create: vi.fn().mockResolvedValue({ id: "prop-1" }) } },
}));

vi.mock("./proposals", () => ({
  resolveComplexProposal: vi.fn().mockResolvedValue({
    params: { vaultId: "v1", payments: [{ label: "Botox", amount: 990_000 }] },
    title: "Pay $ 990.000 from Skin Care",
    fields: [{ label: "Botox", value: "$ 990.000" }],
  }),
}));

import { db } from "@/lib/db";
import { runAgentTurn } from "./run-agent-turn";

it("stores the card's fields on the PendingProposal row", async () => {
  createMessageMock
    .mockResolvedValueOnce({
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "t1", name: "propose_pay_from_vault", input: {} }],
    })
    .mockResolvedValueOnce({ stop_reason: "end_turn", content: [{ type: "text", text: "Done" }] });

  const result = await runAgentTurn({ messages: [{ role: "user", content: "pay it" }] });

  const { data } = vi.mocked(db.pendingProposal.create).mock.calls[0][0];
  expect(data.fields).toEqual([{ label: "Botox", value: "$ 990.000" }]);
  expect(data.channel).toBe("web");
  expect(result.proposals[0].fields).toEqual(data.fields);
});
