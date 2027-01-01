/* ==================== LIGHTWEIGHT OFFLINE SERVICE WORKER ==================== */
const CACHE_NAME = "ob-polar-pwa-v13";
const NETWORK_TIMEOUT_MS = 4000;
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./data/exam-data.json",
  "./assets/logo.png"
];

function networkFirstWithTimeout_(req, isNavigation, timeoutMs) {
  return new Promise(resolve => {
    let settled = false;
    let timer = null;
    const finish = res => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(res);
    };

    const getCached = () =>
      caches.match(req, { ignoreSearch: true })
        .then(cached => cached || (isNavigation ? caches.match("./index.html") : null));

    timer = setTimeout(() => {
      getCached()
        .then(cached => {
          if (cached) finish(cached);
        })
        .catch(() => {});
    }, timeoutMs);

    const fetchPromise = isNavigation ? fetch(req) : fetch(req, { cache: "no-cache" });
    fetchPromise
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
        }
        finish(res);
      })
      .catch(() => {
        getCached()
          .then(cached => finish(cached || Response.error()))
          .catch(() => finish(Response.error()));
      });
  });
}

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_ASSETS.map(url => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith("ob-polar-pwa-") && key !== CACHE_NAME)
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
  const isAppAsset = isSameOrigin && (url.pathname.endsWith("/app.js") || url.pathname.endsWith("/styles.css"));

  // Network-first with 4s cache fallback for HTML shell, app.js, styles.css, and exam JSON
  // (keeps waiting for network if no cached copy exists)
  if (isNavigation || isExamData || isAppAsset) {
    event.respondWith(networkFirstWithTimeout_(req, isNavigation, NETWORK_TIMEOUT_MS));
    return;
  }

  // Stale-while-revalidate for remaining static core assets & Cairo webfont files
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
