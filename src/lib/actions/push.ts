"use server";

import { db } from "@/lib/db";
import { sendPush } from "@/lib/push";

export type PushSubscriptionInput = { endpoint: string; p256dh: string; auth: string };

/** Safe to repeat: the settings page saves the device again each time it opens. */
export async function savePushSubscription({ endpoint, p256dh, auth }: PushSubscriptionInput) {
  if (!endpoint.startsWith("https://") || !p256dh || !auth) throw new Error("Invalid push subscription");
  await db.pushSubscription.upsert({
    where: { endpoint },
    create: { endpoint, p256dh, auth },
    update: { p256dh, auth },
  });
}

export async function deletePushSubscription(endpoint: string) {
  await db.pushSubscription.deleteMany({ where: { endpoint } });
}

/** Whether at least one device got it. */
export async function sendTestPush(): Promise<boolean> {
  const sent = await sendPush({
    title: "Finance Lab",
    body: "Notifications work. Tap to open the Advisor.",
    url: "/chat",
  });
  return sent > 0;
}
