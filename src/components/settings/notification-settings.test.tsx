// Turning push notifications on and off from Settings (ADR-089).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotificationSettings } from "./notification-settings";

const saveMock = vi.fn();
const deleteMock = vi.fn();
vi.mock("@/lib/actions/push", () => ({
  savePushSubscription: (...args: unknown[]) => saveMock(...args),
  deletePushSubscription: (...args: unknown[]) => deleteMock(...args),
  sendTestPush: vi.fn().mockResolvedValue(true),
}));

const ENDPOINT = "https://push.example/phone";
const DEVICE = { endpoint: ENDPOINT, p256dh: "key", auth: "auth" };
const subscription = {
  endpoint: ENDPOINT,
  toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: "key", auth: "auth" } }),
  unsubscribe: vi.fn().mockResolvedValue(true),
};
const pushManager = { getSubscription: vi.fn(), subscribe: vi.fn() };
const requestPermission = vi.fn();

function stubBrowser(permission: NotificationPermission) {
  const registration = { pushManager };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: vi.fn().mockResolvedValue(registration), ready: Promise.resolve(registration) },
  });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission, requestPermission });
}

beforeEach(() => {
  vi.clearAllMocks();
  pushManager.getSubscription.mockResolvedValue(null);
  pushManager.subscribe.mockResolvedValue(subscription);
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("NotificationSettings", () => {
  it("asks for permission and saves this device", async () => {
    stubBrowser("default");
    requestPermission.mockResolvedValue("granted");
    render(<NotificationSettings publicKey="AQID" />);

    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));

    await screen.findByText("On for this device.");
    expect(saveMock).toHaveBeenCalledWith(DEVICE);
    const { applicationServerKey } = pushManager.subscribe.mock.calls[0][0];
    expect([...applicationServerKey]).toEqual([1, 2, 3]);
  });

  it("says it's blocked when permission is refused", async () => {
    stubBrowser("default");
    requestPermission.mockResolvedValue("denied");
    render(<NotificationSettings publicKey="AQID" />);

    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));

    expect(await screen.findByText(/Blocked/)).toBeInTheDocument();
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("saves a device that is already on again, and turns it off", async () => {
    stubBrowser("granted");
    pushManager.getSubscription.mockResolvedValue(subscription);
    render(<NotificationSettings publicKey="AQID" />);

    await userEvent.click(await screen.findByRole("button", { name: "Turn off" }));

    expect(saveMock).toHaveBeenCalledWith(DEVICE);
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith(ENDPOINT));
    expect(await screen.findByRole("button", { name: "Turn on" })).toBeInTheDocument();
  });

  it("explains what's missing on an unsupported browser or an unset server", async () => {
    const { rerender } = render(<NotificationSettings publicKey="AQID" />);
    expect(await screen.findByText(/from the home screen/)).toBeInTheDocument();

    rerender(<NotificationSettings publicKey={null} />);
    expect(screen.getByText(/VAPID keys are missing/)).toBeInTheDocument();
  });
});
