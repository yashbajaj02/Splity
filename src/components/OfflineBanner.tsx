/**
 * OfflineBanner
 *
 * A sticky top banner that shows:
 *   - "Offline" state with a wifi-off icon when navigator.onLine is false
 *   - "Syncing..." indicator with a spinner when pending items are being flushed
 *   - Disappears when fully online and no pending items
 *
 * Uses the OfflineSyncProvider context. Zero layout shift — the banner is
 * absolutely positioned and slides in/out with a CSS transition.
 */
import { WifiOff, RefreshCw, CheckCircle2 } from "lucide-react";
import { useOfflineSync } from "@/hooks/use-offline-sync";
import { useEffect, useState } from "react";

export function OfflineBanner() {
  const { isOnline, pendingSyncCount, isSyncing } = useOfflineSync();
  const [showJustSynced, setShowJustSynced] = useState(false);

  // Show a brief "All synced!" flash when queue drains while online
  useEffect(() => {
    if (isOnline && pendingSyncCount === 0 && !isSyncing) {
      // Only flash if we were previously syncing (don't flash on first load)
    }
  }, [isOnline, pendingSyncCount, isSyncing]);

  // Track previous pending count to detect drain
  const [prevCount, setPrevCount] = useState(pendingSyncCount);
  useEffect(() => {
    if (prevCount > 0 && pendingSyncCount === 0 && isOnline) {
      setShowJustSynced(true);
      const t = setTimeout(() => setShowJustSynced(false), 2500);
      return () => clearTimeout(t);
    }
    setPrevCount(pendingSyncCount);
  }, [pendingSyncCount, isOnline, prevCount]);

  const isVisible = !isOnline || isSyncing || showJustSynced;

  if (!isVisible) return null;

  if (showJustSynced) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed top-0 inset-x-0 z-[9999] flex items-center justify-center gap-2 bg-emerald-600 text-white text-xs font-semibold py-2 px-4 shadow-md animate-in slide-in-from-top-2 duration-300"
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>All synced with cloud!</span>
      </div>
    );
  }

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed top-0 inset-x-0 z-[9999] flex items-center justify-center gap-2 bg-slate-800 text-white text-xs font-semibold py-2 px-4 shadow-md animate-in slide-in-from-top-2 duration-300"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span>
          You&apos;re offline
          {pendingSyncCount > 0
            ? ` · ${pendingSyncCount} expense${pendingSyncCount > 1 ? "s" : ""} pending sync`
            : " · Changes will sync when back online"}
        </span>
      </div>
    );
  }

  if (isSyncing) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed top-0 inset-x-0 z-[9999] flex items-center justify-center gap-2 bg-emerald-700 text-white text-xs font-semibold py-2 px-4 shadow-md animate-in slide-in-from-top-2 duration-300"
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span>Syncing {pendingSyncCount} pending item{pendingSyncCount !== 1 ? "s" : ""}…</span>
      </div>
    );
  }

  return null;
}
