// Service worker for push notifications only (ADR-089): no caching, no fetch
// handler, so it never changes how the app loads.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  // iOS cancels the subscription of an app that gets a push and shows nothing,
  // so an unreadable one still shows a notice.
  let notice = {};
  try {
    notice = event.data?.json() ?? {};
  } catch {
    // Keep the defaults below.
  }
  event.waitUntil(
    self.registration.showNotification(notice.title ?? "Finance Lab", {
      body: notice.body ?? "Open the Advisor to see what's new.",
      data: { url: notice.url ?? "/chat" },
    }),
  );
});

async function openApp(url) {
  const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (!open) return self.clients.openWindow(url);
  await open.focus();
  // Already there: coming back to the front is enough for the chat to refresh.
  if (new URL(open.url).pathname !== url) await open.navigate(url);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openApp(event.notification.data.url));
});
