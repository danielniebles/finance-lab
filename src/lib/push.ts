// Push notifications to the devices that turned them on (ADR-089).
//
// Server-only env vars: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (a pair from
// `npx web-push generate-vapid-keys`). Without them nothing is sent.

import webpush, { WebPushError, type RequestOptions } from "web-push";
import type { PushSubscription } from "@/generated/prisma";
import { db } from "@/lib/db";

export type PushNotice = { title: string; body: string; url: string };

const SEND_TIMEOUT_MS = 10_000;
const DAY_SECONDS = 24 * 60 * 60;

/** Who the push services can reach about this sender; Apple refuses a localhost one. */
function vapidSubject(): string {
  return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "finance-lab.invalid"}`;
}

/** 404 and 410 mean the device turned notifications off or removed the app. */
const isGone = (error: unknown) =>
  error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410);

/**
 * Keeps what the push service answered (ADR-096), to tell a late send from a late
 * delivery. Only the service's host: the full endpoint is enough to address the
 * device. A failure here must not count as a failed send, or Telegram repeats it.
 */
async function recordDelivery(
  title: string,
  endpoint: string,
  startedAt: Date,
  answer: { statusCode?: number; apnsId?: string; error?: string },
): Promise<void> {
  try {
    const durationMs = Date.now() - startedAt.getTime();
    await db.pushDelivery.create({ data: { title, service: new URL(endpoint).host, startedAt, durationMs, ...answer } });
  } catch (error) {
    console.error("[push] could not record the delivery:", error);
  }
}

async function sendToDevice(
  { id, endpoint, p256dh, auth }: PushSubscription,
  notice: PushNotice,
  vapidDetails: RequestOptions["vapidDetails"],
): Promise<boolean> {
  const startedAt = new Date();
  try {
    const { statusCode, headers } = await webpush.sendNotification(
      { endpoint, keys: { p256dh, auth } },
      JSON.stringify(notice),
      { vapidDetails, TTL: DAY_SECONDS, urgency: "high", timeout: SEND_TIMEOUT_MS },
    );
    await recordDelivery(notice.title, endpoint, startedAt, { statusCode, apnsId: headers["apns-id"] });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const statusCode = error instanceof WebPushError ? error.statusCode : undefined;
    await recordDelivery(notice.title, endpoint, startedAt, { statusCode, error: message });
    if (isGone(error)) await db.pushSubscription.deleteMany({ where: { id } });
    else console.error("[push] send failed:", message);
    return false;
  }
}

/** Sends to every device and returns how many push services accepted it. Never throws. */
export async function sendPush(notice: PushNotice): Promise<number> {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  if (!publicKey || !privateKey) return 0;

  try {
    const vapidDetails = { subject: vapidSubject(), publicKey, privateKey };
    const devices = await db.pushSubscription.findMany();
    const sent = await Promise.all(devices.map((device) => sendToDevice(device, notice, vapidDetails)));
    return sent.filter(Boolean).length;
  } catch (error) {
    console.error("[push] could not send:", error);
    return 0;
  }
}
