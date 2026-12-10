const assets = [
  "./",
  "./index.html",
  "./app.css",
  "./manifest.webmanifest",
  "./js/cipher.js",
  "./js/migration.js",
  "./js/app.js",
  "./js/db.js",
  "./js/model.js",
  "./js/backup.js",
  "./js/lock.js",
  "./js/sync.js",
  "./js/ui.js",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];
const prefix = "conversation-shell-" + self.registration.scope + "-";
const version = prefix + "2.0.1-review1";
const urls = new Set(
  assets.map((a) => new URL(a, self.registration.scope).href),
);
self.addEventListener("install", (ev) =>
  ev.waitUntil(caches.open(version).then((c) => c.addAll(assets))),
);
self.addEventListener("activate", (ev) =>
  ev.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith(prefix) && k !== version) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("message", (ev) => {
  if (ev.data === "activate") self.skipWaiting();
});
self.addEventListener("fetch", (ev) => {
  if (ev.request.method === "GET" && urls.has(ev.request.url.split("#")[0]))
    ev.respondWith(
      caches
        .open(version)
        .then(async (c) => (await c.match(ev.request)) || fetch(ev.request)),
    );
});
