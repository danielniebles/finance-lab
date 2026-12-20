// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: { pendingProposal: { findMany: vi.fn() } } }));

const sendPushMock = vi.fn();
vi.mock("@/lib/push", () => ({ sendPush: (...args: unknown[]) => sendPushMock(...args) }));

const sendMessageMock = vi.fn();
vi.mock("@/lib/telegram/api", () => ({ sendMessage: (...args: unknown[]) => sendMessageMock(...args) }));

import { db } from "@/lib/db";
import { buildArrivalNotice, notifyWebArrival } from "./notify-web-arrival";
import type { ProposalDescriptor } from "./types";

const TITLE = "Add expense: Nu — $ 21.700";
const CARD = { id: "p1", title: TITLE } as ProposalDescriptor;

describe("buildArrivalNotice", () => {
  it("names the cards first, then what a rule recorded", () => {
    expect(buildArrivalNotice({ text: "Drafted", proposals: [CARD] }, ["Add expense: X"])).toEqual({
      title: "Waiting for your approval",
      body: `${TITLE}\nRecorded by your rule: Add expense: X`,
      url: "/chat",
    });
    expect(buildArrivalNotice({ text: "", proposals: [] }, [TITLE]).title).toBe("Recorded automatically");
  });

  it("falls back to the reply, without its formatting and cut short", () => {
    const notice = buildArrivalNotice({ text: `**Sorry**, ${"a".repeat(300)}`, proposals: [] }, []);
    expect(notice.body.startsWith("Sorry, ")).toBe(true);
    expect(notice.body).toHaveLength(160);
  });
});

describe("notifyWebArrival", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("TELEGRAM_ALLOWED_CHAT_ID", "12345");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("leaves Telegram alone when a device got the push", async () => {
    sendPushMock.mockResolvedValue(1);
    await notifyWebArrival({ text: "", proposals: [CARD], autoRecorded: [] });
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it("falls back to Telegram when no device did", async () => {
    sendPushMock.mockResolvedValue(0);
    vi.mocked(db.pendingProposal.findMany).mockResolvedValue([{ title: TITLE }] as never);

    await notifyWebArrival({ text: "", proposals: [], autoRecorded: [{ proposalId: "p1", transactionId: "t1" }] });

    expect(sendMessageMock).toHaveBeenCalledWith("12345", expect.stringContaining(`Recorded by your rule: ${TITLE}`));
  });
});
