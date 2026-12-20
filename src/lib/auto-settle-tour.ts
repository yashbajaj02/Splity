export function getAutoSettleTourStorageKey(userId: string) {
  return `splity_auto_settle_tour_v1_${userId}`;
}

export function hasSeenAutoSettleTour(userId: string): boolean {
  if (typeof window === "undefined" || !userId) return true;
  try {
    return window.localStorage.getItem(getAutoSettleTourStorageKey(userId)) === "true";
  } catch {
    return true;
  }
}

export function markAutoSettleTourSeen(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.setItem(getAutoSettleTourStorageKey(userId), "true");
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
