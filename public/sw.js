/**
 * Splity Production Service Worker (PWA)
 * Complete Offline Support with Resilient Single Page App (SPA) Fallback
 */

const CACHE_VERSION = "splity-v3.0";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const API_CACHE = `${CACHE_VERSION}-api`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;

const PRECACHE_ROUTES = [
  "/app",
  "/auth",
  "/",
  "/manifest.json",
  "/favicon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];

// ─── Install ──────────────────────────────────────────────────────────────────
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      // Pre-cache routes individually so redirects or single failures never block others
      await Promise.allSettled(
        PRECACHE_ROUTES.map(async (route) => {
          try {
            const response = await fetch(route, {
              redirect: "follow",
              credentials: "same-origin",
            });
            if (response && response.status === 200) {
              await cache.put(route, response.clone());
              // Store as universal app shell
              if (route === "/app" || route === "/" || route === "/auth") {
                await cache.put("/offline-shell", response.clone());
              }
            }
          } catch (err) {
            console.warn("[SW] Precache item error:", route, err);
          }
        }),
      );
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
            if (key !== SHELL_CACHE && key !== API_CACHE && key !== STATIC_CACHE) {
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

  // 1. Bypass local development server / Vite HMR and live server API routes
  if (
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/node_modules/")
  ) {
    return;
  }

  // 2. Bypass non-GET requests and WebSockets/realtime
  if (
    request.method !== "GET" ||
    url.pathname.includes("/realtime/") ||
    url.protocol.startsWith("ws")
  ) {
    return;
  }

  // 3. Navigation requests (HTML page loads / refreshes)
  // Network-First when online, Seamless SPA fallback when offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches
              .open(SHELL_CACHE)
              .then((cache) => {
                cache.put(request, clone);
                cache.put("/offline-shell", clone);
                cache.put(url.pathname, clone);
              })
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          // OFFLINE: Return cached HTML so React Router mounts & renders cached data!
          const exact = await caches.match(request);
          if (exact) return exact;

          const pathMatch = await caches.match(url.pathname);
          if (pathMatch) return pathMatch;

          const shell = await caches.match("/offline-shell");
          if (shell) return shell;

          const appMatch =
            (await caches.match("/app")) ||
            (await caches.match("/")) ||
            (await caches.match("/auth"));
          if (appMatch) return appMatch;

          // Ultimate fallback: styled offline HTML page with auto-retry
          return new Response(getOfflineHtml(), {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }),
    );
    return;
  }

  // 4. Supabase REST API calls (GET only) — Network-first with cache fallback
  if (url.hostname.includes("supabase.co") && url.pathname.includes("/rest/v1/")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches
              .open(API_CACHE)
              .then((cache) => cache.put(request, clone))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          return new Response(JSON.stringify({ error: "Offline", offline: true }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }),
    );
    return;
  }

  // 5. Static assets (JS, CSS, fonts, images) — Cache-first with background revalidation
  if (
    url.origin === self.location.origin ||
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com" ||
    request.destination === "style" ||
    request.destination === "script" ||
    request.destination === "image" ||
    request.destination === "font"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fetchPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const clone = networkResponse.clone();
              caches
                .open(STATIC_CACHE)
                .then((cache) => cache.put(request, clone))
                .catch(() => {});
            }
            return networkResponse;
          })
          .catch(() => null);

        // If asset is already in cache, serve instantly!
        if (cached) {
          fetchPromise.catch(() => {});
          return cached;
        }

        // Not yet in cache: wait for network
        return fetchPromise.then((res) => res || new Response("", { status: 408 }));
      }),
    );
  }
});

/** Styled emergency offline page (only shown if device has zero cached shell) */
function getOfflineHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Splity — Offline</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      text-align: center;
    }
    .card {
      max-width: 380px;
      margin: 20px;
      padding: 32px 24px;
      background: white;
      border-radius: 24px;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08);
      border: 1px solid #e2e8f0;
    }
    .icon {
      width: 56px;
      height: 56px;
      margin: 0 auto 16px;
      background: #ecfdf5;
      color: #059669;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
    }
    h1 { font-size: 20px; font-weight: 700; margin: 0 0 8px; }
    p { font-size: 14px; color: #64748b; margin: 0 0 24px; line-height: 1.5; }
    button {
      background: #059669;
      color: white;
      border: none;
      padding: 12px 24px;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      width: 100%;
    }
    button:active { transform: scale(0.98); }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">⚡</div>
    <h1>You are offline</h1>
    <p>Please check your internet connection. Splity will automatically reconnect once you are back online.</p>
    <button onclick="window.location.reload()">Retry Now</button>
  </div>
  <script>
    window.addEventListener('online', function() {
      window.location.reload();
    });
  </script>
</body>
</html>`;
}
