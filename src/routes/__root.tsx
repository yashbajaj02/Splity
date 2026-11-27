import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

import appCss from "../styles.css?url";
import { AuthProvider } from "../hooks/use-auth";
import { Toaster } from "../components/ui/sonner";
import { OfflineSyncProvider } from "../hooks/use-offline-sync";
import { OfflineBanner } from "../components/OfflineBanner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6v">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: any; reset: () => void }) {
  if (import.meta.env.DEV) console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        {error && (
          <pre className="mt-3 p-3 bg-red-50 text-red-600 rounded-xl text-xs overflow-x-auto text-left font-mono">
            {error.message || String(error)}
            {"\n"}
            {error.stack}
          </pre>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1.0, viewport-fit=cover" },
      { title: "Splity — Smart Expense Sharing" },
      {
        name: "description",
        content: "Split expenses with friends, roommates and groups.",
      },
      { name: "author", content: "Splity" },
      { name: "theme-color", content: "#16A34A" },
      { name: "msapplication-TileColor", content: "#16A34A" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Splity" },
      { property: "og:title", content: "Splity — Smart Expense Sharing" },
      {
        property: "og:description",
        content: "Split expenses with friends, roommates and groups.",
      },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/icon-512.png" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Splity" },
      { name: "twitter:image", content: "/icon-512.png" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32x32.png" },
      { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16x16.png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(localStorage.getItem('splity-reduce-motion')==='true'){document.documentElement.classList.add('reduce-motion');}}catch(e){}})();`,
          }}
        />
        {children}
        <Scripts />
        <script
          dangerouslySetInnerHTML={{
            __html: `if('serviceWorker' in navigator){
              if(window.location.hostname==='localhost'||window.location.hostname==='127.0.0.1'){
                navigator.serviceWorker.getRegistrations().then(r=>r.forEach(reg=>reg.unregister()));
                if('caches' in window){caches.keys().then(k=>k.forEach(name=>caches.delete(name)));}
              } else {
                window.addEventListener('load',()=>{
                  navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(reg=>{
                    reg.update();
                    reg.addEventListener('updatefound',()=>{
                      const nw=reg.installing;
                      if(nw){
                        nw.addEventListener('statechange',()=>{
                          if(nw.state==='installed'&&navigator.serviceWorker.controller){
                            console.log('[SW] New version detected, reloading to apply updates...');
                            window.location.reload();
                          }
                        });
                      }
                    });
                  }).catch(()=>{});
                });
              }
            }`,
          }}
        />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <OfflineSyncProvider>
          <OfflineBanner />
          <Outlet />
          <Toaster position="top-center" richColors />
        </OfflineSyncProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
