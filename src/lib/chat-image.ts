// Shrinks an image in the browser before it goes to the Advisor (ADR-087): the
// model reads at most ~1568 px on the long side, and Vercel rejects bodies over
// 4.5 MB.

export const CHAT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const MAX_SIDE = 1568;
const JPEG_QUALITY = 0.85;

/** Size that fits in a `maxSide` square, keeping proportions; never larger than the original. */
export function fitWithin(width: number, height: number, maxSide = MAX_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Reads an image file as a JPEG data URL small enough to send. Rejects when the browser can't read it. */
export async function readChatImage(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  // JPEG has no transparency: without this, see-through areas turn black.
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}
