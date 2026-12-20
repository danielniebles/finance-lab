// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    pendingProposal: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    chatMessage: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  },
}));

import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma";
import { clearHistory } from "@/lib/actions/chat";
import { restoreWebProposals, toRestoredProposal } from "./pending-proposals";

const NOW = new Date("2026-12-19T12:00:00Z");
const PENDING_WEB = { channel: { in: ["web", "shortcut"] }, status: "pending" };

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "prop-1",
    action: "propose_pay_from_vault",
    params: { vaultId: "v1", topUp: 462_490, payments: [{ label: "Botox" }], vaultName: "Skin Care" },
    title: "Pay $ 1.160.000 from Skin Care",
    status: "pending",
    fields: [{ label: "Vault", value: "Skin Care" }] as unknown,
    editable: null as unknown,
    createdAt: NOW,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("toRestoredProposal", () => {
  it("shows the stored fields as they were", () => {
    expect(toRestoredProposal(makeRow())).toMatchObject({
      id: "prop-1",
      title: "Pay $ 1.160.000 from Skin Care",
      fields: [{ label: "Vault", value: "Skin Care" }],
    });
  });

  it("falls back to the plain params, without ids or nested data", () => {
    expect(toRestoredProposal(makeRow({ fields: null })).fields.map((f) => f.label)).toEqual([
      "Top Up",
      "Vault Name",
    ]);
  });

  it("brings back the editable fields and the batch", () => {
    const editable = [{ field: "appCategoryId", label: "Category", selectedId: "c1", options: [] }];
    const batch = { cardLabel: "Visa", items: [], categoryOptions: [], walletOptions: [] };
    const restored = toRestoredProposal(makeRow({ params: { batch }, editable }));
    expect(restored.editable).toEqual(editable);
    expect(restored.batch).toEqual(batch);
  });
});

describe("restoreWebProposals", () => {
  it("expires web cards older than 7 days before reading the pending ones", async () => {
    vi.mocked(db.pendingProposal.findMany).mockResolvedValue([makeRow()] as never);

    const restored = await restoreWebProposals(undefined, NOW);

    expect(db.pendingProposal.updateMany).toHaveBeenCalledWith({
      where: { ...PENDING_WEB, createdAt: { lt: new Date("2026-12-12T12:00:00Z") } },
      data: { status: "expired", resolvedAt: NOW },
    });
    expect(db.pendingProposal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: PENDING_WEB }),
    );
    expect(vi.mocked(db.pendingProposal.updateMany).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(db.pendingProposal.findMany).mock.invocationCallOrder[0],
    );
    expect(restored.map((p) => p.id)).toEqual(["prop-1"]);
  });

  it("adds the answered cards of the conversation shown, without auto-records", async () => {
    vi.mocked(db.pendingProposal.findMany).mockResolvedValue([makeRow({ status: "approved" })] as never);

    const restored = await restoreWebProposals(NOW, NOW);

    const where = vi.mocked(db.pendingProposal.findMany).mock.calls[0][0]?.where;
    expect(where).toEqual({
      OR: [
        PENDING_WEB,
        {
          channel: PENDING_WEB.channel,
          status: { not: "pending" },
          createdAt: { gte: NOW },
          fields: { not: Prisma.DbNull },
        },
      ],
    });
    expect(restored[0].status).toBe("approved");
  });
});

describe("clearHistory", () => {
  it("expires the pending web cards with the messages, not the Telegram ones", async () => {
    await clearHistory();

    expect(db.pendingProposal.updateMany).toHaveBeenCalledWith({
      where: PENDING_WEB,
      data: { status: "expired", resolvedAt: expect.any(Date) },
    });
    expect(db.chatMessage.deleteMany).toHaveBeenCalled();
  });
});
