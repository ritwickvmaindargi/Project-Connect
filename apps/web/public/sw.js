// Shows a friendly page when there is no connection. Nothing else is stored, so pages and private data always come from the server.
const CACHE = "cohort-offline-1";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request("/offline.html", { cache: "reload" }))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("cohort-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Sign-in, downloads and everything else under /api are left alone.
  if (e.request.mode !== "navigate" || e.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  e.respondWith(fetch(e.request).catch(async () => (await caches.match("/offline.html")) ?? Response.error()));
});
