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
import { AmbientEffects } from "../components/AmbientEffects";
import { DeskSceneBackground } from "../components/DeskSceneBackground";
import { useThemeSync } from "../hooks/use-theme";
import { useResolvedMotionMode } from "../hooks/use-ambient-preference";
import { MotionConfig } from "framer-motion";

import appCss from "../styles.css?url";
import { AuthProvider } from "../hooks/use-auth";
import { isSupabaseConfigured } from "../lib/supabase";
import { Toaster } from "../components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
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

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  if (import.meta.env.DEV) console.error(error);
  const router = useRouter();
  const errorRecord =
    error && typeof error === "object"
      ? (error as { message?: unknown; stack?: unknown })
      : undefined;
  const message =
    typeof errorRecord?.message === "string"
      ? errorRecord.message
      : String(error ?? "Unknown error");
  const stack = typeof errorRecord?.stack === "string" ? errorRecord.stack : undefined;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        {error !== undefined && error !== null && (
          <pre className="mt-3 p-3 bg-red-50 text-red-600 rounded-xl text-xs overflow-x-auto text-left font-mono">
            {message}
            {"\n"}
            {stack}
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
      { title: "Splity — Split expenses. Stay friends." },
      {
        name: "description",
        content: "Split expenses with friends, roommates and groups.",
      },
      { name: "author", content: "Splity" },
      { name: "theme-color", content: "#0B0F0C" },
      { name: "msapplication-TileColor", content: "#0B0F0C" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Splity" },
      { property: "og:title", content: "Splity — Split expenses. Stay friends." },
      {
        property: "og:description",
        content: "Split expenses with friends, roommates and groups.",
      },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/icon-512.png" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Splity — Split expenses. Stay friends." },
      { name: "twitter:image", content: "/icon-512.png" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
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
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{
          var p=localStorage.getItem('splity-theme');
          var dark=p==='dark'||(p!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);
          document.documentElement.dataset.theme=dark?'dark':'light';
          document.documentElement.classList.toggle('dark',dark);
          var mp=localStorage.getItem('splity-motion-mode');
          if(mp!=='auto'&&mp!=='full'&&mp!=='lite'){
            mp=(localStorage.getItem('splity-reduce-motion')==='true'||localStorage.getItem('splity-ambient-effects')==='off')?'lite':'auto';
          }
          var lowEnd=window.matchMedia('(prefers-reduced-motion: reduce)').matches||(navigator.connection&&navigator.connection.saveData)||(navigator.deviceMemory&&navigator.deviceMemory<=4)||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4);
          var res=mp==='full'?'full':(mp==='lite'?'lite':(lowEnd?'lite':'full'));
          document.documentElement.dataset.motionPreference=mp;
          document.documentElement.dataset.motionMode=res;
          document.documentElement.dataset.ambient=res==='full'?'on':'off';
          document.documentElement.classList.toggle('reduce-motion',res==='lite');
          if(res==='lite'){document.documentElement.setAttribute('data-reduce-motion','true');}
        }catch(e){}})();`,
          }}
        />
        <HeadContent />
      </head>
      <body>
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
  useThemeSync();
  const resolvedMotion = useResolvedMotionMode();
  const { queryClient } = Route.useRouteContext();

  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto max-w-lg px-6 py-16">
        <h1 className="font-display text-xl font-bold">Supabase configuration required</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your local environment or
          deployment settings, then restart or rebuild the app.
        </p>
      </main>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MotionConfig reducedMotion={resolvedMotion === "lite" ? "always" : "user"}>
          <DeskSceneBackground />
          <AmbientEffects />
          <Outlet />
        </MotionConfig>
        <Toaster position="top-center" richColors />
      </AuthProvider>
    </QueryClientProvider>
  );
}
