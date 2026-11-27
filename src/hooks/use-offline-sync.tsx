/**
 * Splity Offline Sync Provider & Hook
 *
 * - Starts the background sync engine once on app boot
 * - Provides { isOnline, pendingSyncCount, isSyncing } to the entire app via context
 * - Shows a toast when the queue is drained (all expenses synced)
 */
import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import { toast } from "sonner";
import { startBackgroundSync, getSyncQueueItems } from "@/lib/offline-db";
import { executeSyncAction } from "@/lib/api";

interface SyncState {
  isOnline: boolean;
  pendingSyncCount: number;
  isSyncing: boolean;
  refreshPendingCount: () => Promise<void>;
}

const SyncContext = createContext<SyncState>({
  isOnline: true,
  pendingSyncCount: 0,
  isSyncing: false,
  refreshPendingCount: async () => {},
});

export function OfflineSyncProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const startedRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    try {
      const items = await getSyncQueueItems();
      setPendingSyncCount(items.length);
    } catch {
      setPendingSyncCount(0);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Track online / offline
    const handleOnline = () => {
      setIsOnline(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    // Track sync queue changes
    const handleQueueUpdated = () => refreshPendingCount();

    // Track individual item sync completions
    const handleSynced = async () => {
      setIsSyncing(false);
      const items = await getSyncQueueItems().catch(() => []);
      const remaining = items.length;
      setPendingSyncCount(remaining);
      if (remaining === 0) {
        toast.success("All expenses synced!", {
          description: "Your offline data is now saved to the cloud.",
          duration: 3000,
        });
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("splity:sync_queue_updated", handleQueueUpdated);
    window.addEventListener("splity:synced", handleSynced);

    // Initial count
    refreshPendingCount();

    // Start background sync engine exactly once per app lifecycle
    if (!startedRef.current) {
      startedRef.current = true;
      startBackgroundSync(async (item) => {
        setIsSyncing(true);
        try {
          const success = await executeSyncAction(item);
          return success;
        } finally {
          setIsSyncing(false);
        }
      });
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("splity:sync_queue_updated", handleQueueUpdated);
      window.removeEventListener("splity:synced", handleSynced);
    };
  }, [refreshPendingCount]);

  return (
    <SyncContext.Provider value={{ isOnline, pendingSyncCount, isSyncing, refreshPendingCount }}>
      {children}
    </SyncContext.Provider>
  );
}

/** Use anywhere in the app to get sync state */
export function useOfflineSync() {
  return useContext(SyncContext);
}
