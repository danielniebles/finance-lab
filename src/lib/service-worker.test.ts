// @vitest-environment node
//
// Runs public/sw.js against a stand-in for the worker's global scope.

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

function loadWorker(windows: unknown[] = []) {
  const handlers: Record<string, Handler> = {};
  const scope = {
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
    registration: { showNotification: vi.fn().mockResolvedValue(undefined) },
    clients: { matchAll: vi.fn().mockResolvedValue(windows), openWindow: vi.fn() },
  };
  new Function("self", readFileSync("public/sw.js", "utf8"))(scope);
  const fire = async (type: string, event: Record<string, unknown>) => {
    let work: unknown;
    handlers[type]({ ...event, waitUntil: (promise: unknown) => (work = promise) });
    await work;
  };
  return { scope, fire };
}

const click = { notification: { close: vi.fn(), data: { url: "/chat" } } };

describe("service worker", () => {
  it("shows the notice it receives", async () => {
    const { scope, fire } = loadWorker();
    await fire("push", { data: { json: () => ({ title: "T", body: "B", url: "/chat" }) } });
    expect(scope.registration.showNotification).toHaveBeenCalledWith("T", { body: "B", data: { url: "/chat" } });
  });

  it("still shows something when the push can't be read", async () => {
    const { scope, fire } = loadWorker();
    await fire("push", { data: { json: () => { throw new Error("bad"); } } });
    await fire("push", { data: null });
    expect(scope.registration.showNotification).toHaveBeenCalledTimes(2);
  });

  it("opens the app on the Advisor, or brings the open one there", async () => {
    const closed = loadWorker();
    await closed.fire("notificationclick", click);
    expect(closed.scope.clients.openWindow).toHaveBeenCalledWith("/chat");

    const page = { url: "https://app.example/overview", focus: vi.fn(), navigate: vi.fn() };
    await loadWorker([page]).fire("notificationclick", click);
    expect(page.focus).toHaveBeenCalled();
    expect(page.navigate).toHaveBeenCalledWith("/chat");

    const chat = { url: "https://app.example/chat", focus: vi.fn(), navigate: vi.fn() };
    await loadWorker([chat]).fire("notificationclick", click);
    expect(chat.navigate).not.toHaveBeenCalled();
  });
});
