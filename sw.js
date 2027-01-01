/* ==================== LIGHTWEIGHT OFFLINE SERVICE WORKER ==================== */
const CACHE_NAME = "ob-polar-pwa-v10";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./data/exam-data.json",
  "./assets/logo.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Never cache live leaderboard / admin API calls
  if (url.searchParams.has("action") || url.searchParams.has("_t")) return;

  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";

  if (!isSameOrigin && !isGoogleFont) return;

  const isNavigation = req.mode === "navigate";
  const isExamData = isSameOrigin && url.pathname.endsWith("/data/exam-data.json");

  // Network-first with offline cache fallback for HTML shell and exam JSON
  if (isNavigation || isExamData) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true })
            .then(cached => cached || (isNavigation ? caches.match("./index.html") : Response.error()))
        )
    );
    return;
  }

  // Stale-while-revalidate for static core assets & Cairo webfont files
  event.respondWith(
    caches.match(req, { ignoreSearch: isSameOrigin }).then(cached => {
      const networkFetch = fetch(req)
        .then(res => {
          if (res && (res.ok || res.type === "opaque")) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || Response.error());

      return cached || networkFetch;
    })
  );
});
