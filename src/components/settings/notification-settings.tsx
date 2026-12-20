"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ListRow } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { deletePushSubscription, savePushSubscription, sendTestPush } from "@/lib/actions/push";
import { NotificationIcon } from "@/lib/icons";

type Status = "loading" | "unsupported" | "blocked" | "off" | "on";

const STATUS_TEXT: Record<Status, string> = {
  loading: "Checking this device…",
  unsupported: "On iPhone, open Finance Lab from the home screen to turn them on.",
  blocked: "Blocked for Finance Lab. Allow them in this device's settings.",
  off: "Off on this device. The notices go to Telegram.",
  on: "On for this device.",
};

const isSupported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** The browser wants the base64url key as bytes. */
function keyToBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

async function save(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  await savePushSubscription({
    endpoint: endpoint ?? "",
    p256dh: keys?.p256dh ?? "",
    auth: keys?.auth ?? "",
  });
}

async function readStatus(): Promise<Status> {
  if (!isSupported()) return "unsupported";
  const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  if (Notification.permission === "denied") return "blocked";
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return "off";
  // The server may have dropped it after a failed send.
  await save(subscription);
  return "on";
}

async function turnOn(publicKey: string): Promise<Status> {
  // First, and before anything slow: iOS only asks right after a tap.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyToBytes(publicKey),
  });
  await save(subscription);
  return "on";
}

async function turnOff(): Promise<Status> {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await deletePushSubscription(subscription.endpoint);
    await subscription.unsubscribe();
  }
  return "off";
}

export function NotificationSettings({ publicKey }: { publicKey: string | null }) {
  const [status, setStatus] = useState<Status>("loading");
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    readStatus().then(setStatus, () => setStatus("off"));
  }, []);

  async function run(change: () => Promise<Status>) {
    setIsBusy(true);
    try {
      setStatus(await change());
    } catch (error) {
      console.error("[NotificationSettings]", error);
      toast.error("Couldn't change notifications. Try again.");
    } finally {
      setIsBusy(false);
    }
  }

  async function test(): Promise<Status> {
    if (await sendTestPush()) toast.success("Test sent.");
    else toast.error("The test didn't go out. Turn notifications off and on again.");
    return "on";
  }

  return (
    <section className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
      <ListRow
        icon={NotificationIcon}
        iconTone={status === "on" ? "positive" : "neutral"}
        title="Advisor notices"
        subtitle={
          <span className="whitespace-normal">
            {publicKey ? STATUS_TEXT[status] : "Not set up on the server: the VAPID keys are missing."}
          </span>
        }
      />
      {publicKey && (status === "on" || status === "off") && (
        <div className="mt-3 flex flex-wrap gap-2">
          {status === "off" ? (
            <Button size="sm" disabled={isBusy} onClick={() => run(() => turnOn(publicKey))}>
              Turn on
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" disabled={isBusy} onClick={() => run(test)}>
                Send a test
              </Button>
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => run(turnOff)}>
                Turn off
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
