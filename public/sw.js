/**
 * Splity Service Worker — Production PWA
 *
 * Strategy:
 *  - App shell (index.html + all JS/CSS chunks)  → Cache-first + background update
 *  - Supabase REST GET requests                   → Network-first, 3s timeout, IndexedDB cache fallback
 *  - Non-GET / realtime / WebSocket              → Never intercept (always bypass)
 *  - Supabase POST/PATCH/DELETE                   → Always network-only (never cache mutations)
 *  - Localhost / dev ports                        → Always bypass (dev mode safety)
 *
 * Offline fallback: Returns the cached app shell so the React app can boot offline.
 */

const CACHE_VERSION = "splity-v2.2";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const API_CACHE = `${CACHE_VERSION}-api`;
const FONT_CACHE = `${CACHE_VERSION}-fonts`;

// App shell assets to pre-cache on install
const SHELL_URLS = [
  "/",
  "/manifest.json",
  "/favicon.ico",
  "/favicon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];

// ─── Install ──────────────────────────────────────────────────────────────────
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => {
      return cache.addAll(SHELL_URLS).catch((err) => {
        console.warn("[SW] Shell pre-cache partially failed:", err);
      });
    }),
  );
});

// ─── Activate ─────────────────────────────────────────────────────────────────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            // Delete all old version caches immediately
            if (key !== SHELL_CACHE && key !== API_CACHE && key !== FONT_CACHE) {
              console.log("[SW] Deleting stale cache:", key);
              return caches.delete(key);
            }
          }),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// ─── Fetch ────────────────────────────────────────────────────────────────────
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. Never intercept dev server, Vite HMR, localhost
  if (
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/node_modules/")
  ) {
    return;
  }

  // 2. Skip non-GET, WebSocket, and realtime
  if (
    request.method !== "GET" ||
    url.pathname.includes("/realtime/") ||
    url.protocol.startsWith("ws")
  ) {
    return;
  }

  // 3. Navigation requests (HTML pages): ALWAYS Network-First
  // This ensures other devices/phones immediately get the latest deployed code!
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, clone)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          // Offline fallback: serve cached page or cached root shell
          const cached = await caches.match(request);
          if (cached) return cached;
          const rootCached = await caches.match("/");
          if (rootCached) return rootCached;
          return new Response("App is offline. Please reconnect.", {
            status: 503,
            headers: { "Content-Type": "text/plain" },
          });
        })
    );
    return;
  }

  // 4. Supabase REST API — Network-first with 3s timeout, then cached GET fallback
  if (url.hostname.includes("supabase.co") && url.pathname.includes("/rest/v1/")) {
    event.respondWith(networkFirstWithTimeout(request, API_CACHE, 3000));
    return;
  }

  // 5. Google Fonts / other CDN fonts — Cache-first
  if (
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com"
  ) {
    event.respondWith(cacheFirst(request, FONT_CACHE));
    return;
  }

  // 6. Static assets (hashed JS, CSS, images) — Cache-first with network fallback
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirstWithUpdate(request, SHELL_CACHE));
    return;
  }
});

// ─── Strategy helpers ─────────────────────────────────────────────────────────

/** Network-first with timeout. Falls back to cache, then offline shell. */
async function networkFirstWithTimeout(request, cacheName, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(request, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (response && response.status === 200) {
      const clone = response.clone();
      caches.open(cacheName).then((cache) => cache.put(request, clone)).catch(() => {});
    }
    return response;
  } catch {
    clearTimeout(timeoutId);
    // Try cache fallback
    const cached = await caches.match(request);
    if (cached) return cached;

    // Return structured offline error for API requests
    return new Response(JSON.stringify({ error: "Offline", offline: true }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}

/** Cache-first. Network fallback + cache update. */
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const clone = response.clone();
      caches.open(cacheName).then((cache) => cache.put(request, clone)).catch(() => {});
    }
    return response;
  } catch {
    return new Response("Offline", { status: 503 });
  }
}

/** Cache-first + background update (stale-while-revalidate). Falls back to offline shell. */
async function cacheFirstWithUpdate(request, cacheName) {
  const cached = await caches.match(request);

  const networkFetch = fetch(request)
    .then((response) => {
      if (response && response.status === 200) {
        const clone = response.clone();
        caches.open(cacheName).then((cache) => cache.put(request, clone)).catch(() => {});
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Serve cached immediately, update in background
    networkFetch.catch(() => {});
    return cached;
  }

  // No cache: wait for network
  const response = await networkFetch;
  if (response) return response;

  // Ultimate fallback: serve the cached app shell (index.html)
  const shell = await caches.match("/");
  if (shell) return shell;

  return new Response("App offline. Please reload when connected.", {
    status: 503,
    headers: { "Content-Type": "text/plain" },
  });
}
