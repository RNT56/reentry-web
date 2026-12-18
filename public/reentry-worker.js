/* The installed app starts from a fresh server document. Store only this
   neutral recovery screen. Never intercept API calls, account data or media. */
const version = "reentry-recovery-v1";
const recovery = ["/offline.html", "/offline.js"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(recovery)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("reentry-recovery-") && key !== version)
          await caches.delete(key);
      }
      await self.registration.navigationPreload?.enable();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/offline.js" && request.destination === "script") {
    event.respondWith(
      caches
        .match("/offline.js", { cacheName: version })
        .then((response) => response || fetch(request)),
    );
    return;
  }
  if (request.mode !== "navigate" || url.pathname !== "/") return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) || (await fetch(request));
      } catch (error) {
        const fallback = await caches.match("/offline.html", {
          cacheName: version,
        });
        if (!fallback) throw error;
        return fallback;
      }
    })(),
  );
});
