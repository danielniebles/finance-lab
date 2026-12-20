// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebPushError } from "web-push";

const { sendNotificationMock } = vi.hoisted(() => ({ sendNotificationMock: vi.fn() }));
vi.mock("web-push", async (importOriginal) => {
  const actual = await importOriginal<typeof import("web-push")>();
  return { ...actual, default: { ...actual, sendNotification: sendNotificationMock } };
});

vi.mock("@/lib/db", () => ({
  db: { pushSubscription: { findMany: vi.fn(), deleteMany: vi.fn() } },
}));

import { db } from "@/lib/db";
import { sendPush } from "./push";

const NOTICE = { title: "Advisor", body: "Hi", url: "/chat" };
const device = (id: string) => ({
  id,
  endpoint: `https://push.example/${id}`,
  p256dh: "key",
  auth: "auth",
  createdAt: new Date(),
});
const failure = (statusCode: number) => new WebPushError("failed", statusCode, {}, "", "https://push.example");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  vi.mocked(db.pushSubscription.findMany).mockResolvedValue([device("phone"), device("laptop")]);
  sendNotificationMock.mockResolvedValue({ statusCode: 201 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sendPush", () => {
  it("sends the notice to every device", async () => {
    expect(await sendPush(NOTICE)).toBe(2);
    const [subscription, payload] = sendNotificationMock.mock.calls[0];
    expect(subscription).toEqual({ endpoint: "https://push.example/phone", keys: { p256dh: "key", auth: "auth" } });
    expect(JSON.parse(payload)).toEqual(NOTICE);
  });

  it("forgets a device whose subscription is gone", async () => {
    sendNotificationMock.mockRejectedValueOnce(failure(410));

    expect(await sendPush(NOTICE)).toBe(1);
    expect(db.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: "phone" } });
  });

  it("keeps a device after any other failure", async () => {
    sendNotificationMock.mockRejectedValue(failure(500));

    expect(await sendPush(NOTICE)).toBe(0);
    expect(db.pushSubscription.deleteMany).not.toHaveBeenCalled();
  });

  it("sends nothing without keys, and never throws", async () => {
    vi.mocked(db.pushSubscription.findMany).mockRejectedValueOnce(new Error("db down"));
    expect(await sendPush(NOTICE)).toBe(0);

    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(await sendPush(NOTICE)).toBe(0);
    expect(sendNotificationMock).not.toHaveBeenCalled();
  });
});
