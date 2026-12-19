// @vitest-environment node
//
// Unit tests for POST /api/proposals/resolve: a resolved web card leaves the
// same event row in the Advisor's history as a Telegram one (ADR-051).

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const { resolveProposalMock, saveMessageMock } = vi.hoisted(() => ({
  resolveProposalMock: vi.fn(),
  saveMessageMock: vi.fn(),
}));
vi.mock("@/lib/agent/execute-proposal", () => ({ resolveProposal: resolveProposalMock }));
vi.mock("@/lib/actions/chat", () => ({ saveMessage: saveMessageMock }));

import { POST } from "./route";

function post(body: unknown): Promise<Response> {
  return POST({ json: async () => body } as NextRequest);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("POST /api/proposals/resolve — event log", () => {
  it.each([
    ["approve", "proposal_approved"],
    ["dismiss", "proposal_dismissed"],
  ])("logs a web event on %s", async (choiceId, event) => {
    resolveProposalMock.mockResolvedValue({ ok: true, message: "Done" });

    const res = await post({ proposalId: "p1", choiceId });

    expect(await res.json()).toEqual({ ok: true, message: "Done" });
    expect(saveMessageMock).toHaveBeenCalledTimes(1);
    expect(saveMessageMock).toHaveBeenCalledWith("event", `⟦event⟧ ${event} id=p1`, "web");
  });

  it("logs nothing when the proposal could not be resolved", async () => {
    resolveProposalMock.mockResolvedValue({ ok: false, message: "Proposal is already approved." });

    await post({ proposalId: "p1", choiceId: "approve" });

    expect(saveMessageMock).not.toHaveBeenCalled();
  });

  it("does not log a rule_offer, which the web card never shows", async () => {
    resolveProposalMock.mockResolvedValue({
      ok: true,
      message: "Approved",
      learnRuleNudge: "Want me to remember this?",
      learnRuleOffer: { matchType: "MERCHANT", matchValue: "UBER", category: "", wallet: "", tags: "" },
    });

    await post({ proposalId: "p1", choiceId: "approve" });

    expect(saveMessageMock).toHaveBeenCalledTimes(1);
    expect(saveMessageMock.mock.calls[0][1]).not.toContain("rule_offer");
  });

  it("rejects a request without a choice and logs nothing", async () => {
    const res = await post({ proposalId: "p1" });

    expect(res.status).toBe(400);
    expect(resolveProposalMock).not.toHaveBeenCalled();
    expect(saveMessageMock).not.toHaveBeenCalled();
  });
});
