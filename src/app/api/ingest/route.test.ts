// @vitest-environment node
//
// Unit tests for POST /api/ingest — auth + validation are pure request-in/
// response-out logic, directly testable without a live server. Coverage per
// ~/.claude/agents/standards/testing.md: correct bearer proceeds, wrong/missing
// bearer 401s with no side effects, missing/empty text 400s.
//
// The deferred `after()`-scheduled agent-turn-to-Telegram delivery path is NOT
// asserted end-to-end here — that's the same category of e2e gap already
// accepted for runAgentTurn() itself elsewhere in this codebase. `next/server`'s
// real `after()` throws when called outside a request scope (see
// node_modules/next/dist/server/after/after.js), so it's mocked to invoke its
// callback synchronously — good enough to prove scheduling did/didn't happen
// without needing a real Next.js request context.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const afterMock = vi.fn((cb: () => Promise<void>) => {
  void cb();
});

vi.mock("next/server", () => ({
  after: (cb: () => Promise<void>) => afterMock(cb),
}));

const runTurnAndDeliverToTelegramMock = vi.fn().mockResolvedValue(undefined);
const runImageTurnAndDeliverToTelegramMock = vi.fn().mockResolvedValue(undefined);
const runTurnForWebMock = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/agent/deliver-to-web", () => ({
  runTurnForWeb: (...args: unknown[]) => runTurnForWebMock(...args),
}));

vi.mock("@/lib/agent/deliver-to-telegram", () => ({
  runTurnAndDeliverToTelegram: (...args: unknown[]) =>
    runTurnAndDeliverToTelegramMock(...args),
  runImageTurnAndDeliverToTelegram: (...args: unknown[]) =>
    runImageTurnAndDeliverToTelegramMock(...args),
}));

import { POST } from "./route";

// Minimal stand-in for NextRequest — the handler only reads `.headers.get()`
// and `.json()`, so a lightweight object satisfies the contract without
// constructing a real Next.js request.
function makeRequest(opts: { authorization?: string; body?: unknown }): Parameters<typeof POST>[0] {
  return {
    headers: { get: (name: string) => (name === "authorization" ? opts.authorization ?? null : null) },
    json: async () => opts.body,
  } as unknown as Parameters<typeof POST>[0];
}

const BEARER = "Bearer correct-secret";

describe("POST /api/ingest", () => {
  const ORIGINAL_SECRET = process.env.INGEST_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.INGEST_SECRET = "correct-secret";
  });

  afterEach(() => {
    process.env.INGEST_SECRET = ORIGINAL_SECRET;
  });

  it("returns 200 { ok: true } and schedules delivery for a correct bearer + non-empty text", async () => {
    const req = makeRequest({
      authorization: BEARER,
      body: { text: "Compra aprobada por $45.000 en RAPPI" },
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });
    expect(afterMock).toHaveBeenCalledTimes(1);
    expect(runTurnAndDeliverToTelegramMock).toHaveBeenCalledWith(
      "Compra aprobada por $45.000 en RAPPI",
      { channel: "shortcut" },
    );
  });

  it("returns 401 and does nothing for a missing bearer token", async () => {
    const req = makeRequest({ body: { text: "hello" } });

    const res = await POST(req);

    expect(res.status).toBe(401);
    expect(afterMock).not.toHaveBeenCalled();
    expect(runTurnAndDeliverToTelegramMock).not.toHaveBeenCalled();
  });

  it("returns 401 and does nothing for a mismatched bearer token", async () => {
    const req = makeRequest({
      authorization: "Bearer wrong-secret",
      body: { text: "hello" },
    });

    const res = await POST(req);

    expect(res.status).toBe(401);
    expect(afterMock).not.toHaveBeenCalled();
    expect(runTurnAndDeliverToTelegramMock).not.toHaveBeenCalled();
  });

  it("returns 400 for missing text", async () => {
    const req = makeRequest({ authorization: BEARER, body: {} });

    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(afterMock).not.toHaveBeenCalled();
  });

  it("returns 400 for empty text", async () => {
    const req = makeRequest({
      authorization: BEARER,
      body: { text: "" },
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(afterMock).not.toHaveBeenCalled();
  });

  it("returns 400 for whitespace-only text", async () => {
    const req = makeRequest({
      authorization: BEARER,
      body: { text: "   " },
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(afterMock).not.toHaveBeenCalled();
  });

  describe("images and web delivery (ADR-087)", () => {
    const JPEG = "/9j/4AAQSkZJRgABAQAAAQ==";
    const IMAGE = { base64: JPEG, mediaType: "image/jpeg" };
    const send = (body: unknown) => POST(makeRequest({ authorization: BEARER, body }));

    it("keeps text for the web Advisor and sends nothing to Telegram", async () => {
      const res = await send({ text: "Compra $45.000", deliverTo: "web" });

      expect(res.status).toBe(200);
      expect(runTurnForWebMock).toHaveBeenCalledWith({ text: "Compra $45.000", image: undefined });
      expect(runTurnAndDeliverToTelegramMock).not.toHaveBeenCalled();
    });

    it("keeps an image for the web Advisor, with no text needed", async () => {
      await send({ image: JPEG, deliverTo: "web" });

      expect(runTurnForWebMock).toHaveBeenCalledWith({ text: "", image: IMAGE });
      expect(runImageTurnAndDeliverToTelegramMock).not.toHaveBeenCalled();
    });

    it("sends an image to Telegram by default, its text as the instruction", async () => {
      await send({ image: JPEG, text: "paid with Nu" });

      expect(runImageTurnAndDeliverToTelegramMock).toHaveBeenCalledWith(IMAGE, {
        channel: "shortcut",
        instruction: "paid with Nu",
      });
    });

    it.each([
      [{ image: "bm90IGFuIGltYWdl" }, /JPEG, PNG/],
      [{ text: "hola", deliverTo: "email" }, /deliverTo/],
      [null, /text or image/],
    ])("returns 400 with the reason for %j", async (body, reason) => {
      const res = await send(body);

      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(reason);
      expect(afterMock).not.toHaveBeenCalled();
    });
  });
});
