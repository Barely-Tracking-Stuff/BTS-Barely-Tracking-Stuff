// Offline cache for the app shell. Bump VERSION when you deploy changes.
const VERSION = "bts-1.17.1";
const FILES = ["./", "index.html", "app.js", "ui.js", "icon-data.js", "outlook-sync.js", "tour.js", "extras.js", "io.js", "codes.js", "starting-projects.js", "xlsx.js", "manifest.webmanifest", "icon.svg", "img/ecri-tools.png", "img/bulk-labour.png", "img/bulk-options.png", "img/update-live.png", "icon-192.png", "icon-512.png", "icon-maskable.png", "icon.ico"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first (so updates arrive), fall back to cache when offline.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
