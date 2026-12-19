// External text ingress — lets an authenticated external client (an iPhone
// Shortcut forwarding a bank notification or a screenshot) send text, a base64
// image or both to the agent. This is a third channel over the
// channel-agnostic runAgentTurn(); the reply/proposal goes to Telegram (ADR-028)
// or, with `deliverTo: "web"`, waits in the web Advisor (ADR-087).
//
// Required server-only env var: INGEST_SECRET — bearer token compared against
// the Authorization header. No default; must be set in the environment.

import { after, NextRequest } from "next/server";
import {
  runImageTurnAndDeliverToTelegram,
  runTurnAndDeliverToTelegram,
} from "@/lib/agent/deliver-to-telegram";
import { runTurnForWeb } from "@/lib/agent/deliver-to-web";
import { parseImageInput, type ImageInput } from "@/lib/agent/image-input";

type IngestInput = { text: string; image?: ImageInput; deliverTo: "telegram" | "web" };

function isAuthorized(req: NextRequest): boolean {
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  return token !== "" && token === process.env.INGEST_SECRET;
}

// Each error says what to fix: the Shortcut shows it as is.
function parseBody(body: unknown): IngestInput | { error: string } {
  const { text: rawText, image: rawImage, deliverTo = "telegram" } = (body ?? {}) as Record<string, unknown>;
  const text = typeof rawText === "string" ? rawText.trim() : "";

  if (deliverTo !== "telegram" && deliverTo !== "web") {
    return { error: 'deliverTo must be "telegram" or "web"' };
  }
  if (!rawImage) return text ? { text, deliverTo } : { error: "text or image is required" };

  const { image, error } = parseImageInput(rawImage);
  return image ? { text, image, deliverTo } : { error };
}

function deliver({ text, image, deliverTo }: IngestInput): Promise<void> {
  if (deliverTo === "web") return runTurnForWeb({ text, image });
  if (image) {
    return runImageTurnAndDeliverToTelegram(image, {
      channel: "shortcut",
      instruction: text || undefined,
    });
  }
  return runTurnAndDeliverToTelegram(text, { channel: "shortcut" });
}

export async function POST(req: NextRequest): Promise<Response> {
  if (!isAuthorized(req)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const input = parseBody(await req.json().catch(() => null));
  if ("error" in input) {
    return Response.json({ ok: false, error: input.error }, { status: 400 });
  }

  // Acknowledge immediately; run the agent turn + delivery asynchronously
  // so the Shortcut doesn't wait on multiple model + DB round-trips.
  after(async () => {
    try {
      await deliver(input);
    } catch (err) {
      console.error("[ingest/route] after() error:", err);
    }
  });

  return Response.json({ ok: true });
}
