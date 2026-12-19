// Images sent to the Advisor over HTTP (web chat, /api/ingest): validation and
// the user message they become (ADR-087). Pure, so both routes share it.

import type { ContentBlockParam } from "@anthropic-ai/sdk/resources/messages";

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";
export type ImageInput = { base64: string; mediaType: ImageMediaType };

/** Vercel rejects request bodies over 4.5 MB, so a larger image never gets this far in production. */
export const MAX_IMAGE_BASE64_LENGTH = 4_500_000;

export const DEFAULT_IMAGE_INSTRUCTION = "Draft what this screenshot shows for my approval.";

/** The type comes from the bytes: a Shortcut may convert the image and still name the old type. */
function sniffMediaType(base64: string): ImageMediaType | null {
  const head = Buffer.from(base64.slice(0, 16), "base64").toString("latin1");
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("\x89PNG")) return "image/png";
  if (head.startsWith("GIF8")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Reads a base64 image, with or without a data URL prefix or line breaks (Shortcuts adds them every 76 characters). */
export function parseImageInput(
  value: unknown,
): { image: ImageInput; error?: undefined } | { image?: undefined; error: string } {
  if (typeof value !== "string") return { error: "image must be a base64 string" };
  const base64 = value.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (base64.length > MAX_IMAGE_BASE64_LENGTH) return { error: "image is too large, resize it first" };
  const mediaType = sniffMediaType(base64);
  if (!mediaType) return { error: "image must be a JPEG, PNG, WebP or GIF" };
  return { image: { base64, mediaType } };
}

export function buildImageContent(image: ImageInput, text?: string): ContentBlockParam[] {
  return [
    {
      type: "image",
      source: { type: "base64", media_type: image.mediaType, data: image.base64 },
    },
    { type: "text", text: text || DEFAULT_IMAGE_INSTRUCTION },
  ];
}

/** What the history keeps in place of the image, whose bytes are never stored. */
export function imagePlaceholder(text?: string): string {
  return text ? `📸 [image] ${text}` : "📸 [image]";
}
