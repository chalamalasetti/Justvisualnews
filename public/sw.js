// Network first, falling back to the last copy we saw, so the app still opens offline.
const CACHE = "jvn-v15";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/_vercel/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});

// The morning briefing notification (api/push.js).
self.addEventListener("push", (e) => {
  let msg = {};
  try {
    msg = e.data?.json() ?? {};
  } catch {}
  e.waitUntil(
    self.registration.showNotification(msg.title || "Your 3-minute briefing is ready", {
      body: msg.body || "The ten stories that matter today, in pictures.",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "briefing",
      data: { url: msg.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      return open ? open.navigate(url).then((c) => (c ?? open).focus()) : self.clients.openWindow(url);
    }),
  );
});
