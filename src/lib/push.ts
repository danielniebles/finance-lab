// Push notifications to the devices that turned them on (ADR-089).
//
// Server-only env vars: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (a pair from
// `npx web-push generate-vapid-keys`). Without them nothing is sent.

import webpush, { WebPushError } from "web-push";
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

/** Sends to every device and returns how many push services accepted it. Never throws. */
export async function sendPush(notice: PushNotice): Promise<number> {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  if (!publicKey || !privateKey) return 0;

  try {
    const devices = await db.pushSubscription.findMany();
    const sent = await Promise.all(
      devices.map(async ({ id, endpoint, p256dh, auth }) => {
        try {
          await webpush.sendNotification(
            { endpoint, keys: { p256dh, auth } },
            JSON.stringify(notice),
            {
              vapidDetails: { subject: vapidSubject(), publicKey, privateKey },
              TTL: DAY_SECONDS,
              urgency: "high",
              timeout: SEND_TIMEOUT_MS,
            },
          );
          return true;
        } catch (error) {
          if (isGone(error)) await db.pushSubscription.deleteMany({ where: { id } });
          else console.error("[push] send failed:", error instanceof Error ? error.message : error);
          return false;
        }
      }),
    );
    return sent.filter(Boolean).length;
  } catch (error) {
    console.error("[push] could not send:", error);
    return 0;
  }
}
