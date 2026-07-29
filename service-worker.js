// service-worker.js
// Caches the app shell so the app keeps working fully offline and can be
// installed as a PWA. This app never makes network requests on its own —
// this worker only exists to serve local files from cache when offline.

const CACHE_NAME = "image-tournament-cache-v1";

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/style.css",
  "./js/main.js",
  "./js/db.js",
  "./js/tournament.js",
  "./icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// Cache-first strategy: since everything is local/static, always prefer the
// cached copy, falling back to network only if somehow not cached yet, and
// finally to the cached index.html as an offline fallback for navigations.
self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Only handle GET requests for same-origin resources.
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          // Populate cache for next time (best-effort, ignore failures).
          const resClone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone)).catch(() => {});
          return res;
        })
        .catch(() => {
          if (req.mode === "navigate") return caches.match("./index.html");
          return new Response("", { status: 504, statusText: "Offline" });
        });
    })
  );
});
