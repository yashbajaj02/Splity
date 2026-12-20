import { useSyncExternalStore } from "react";

export type MotionMode = "auto" | "full" | "lite";
export type ResolvedMotionMode = "full" | "lite";

const MODE_KEY = "splity-motion-mode";
const LEGACY_AMBIENT_KEY = "splity-ambient-effects";
const LEGACY_REDUCE_KEY = "splity-reduce-motion";
const EVENT = "splity:ambient";

/**
 * Heuristic check for low-power devices, data-saver connections,
 * or OS-level reduced-motion preferences so SplityPay stays smooth
 * on budget phones and older PCs automatically.
 */
export function detectLowPowerOrReduced(): { lite: boolean; reason: string | null } {
  if (typeof window === "undefined") return { lite: false, reason: null };
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return { lite: true, reason: "system reduced motion" };
    }
    const nav = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };
    if (nav.connection?.saveData) {
      return { lite: true, reason: "data saver on" };
    }
    if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4) {
      return { lite: true, reason: "low-memory device" };
    }
    if (typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency <= 4) {
      return { lite: true, reason: "low-power CPU" };
    }
  } catch {
    return { lite: false, reason: null };
  }
  return { lite: false, reason: null };
}

export function readMotionMode(): MotionMode {
  if (typeof window === "undefined") return "auto";
  try {
    const stored = localStorage.getItem(MODE_KEY);
    if (stored === "auto" || stored === "full" || stored === "lite") return stored;
    // Migrate legacy separate toggles cleanly
    if (localStorage.getItem(LEGACY_REDUCE_KEY) === "true") return "lite";
    if (localStorage.getItem(LEGACY_AMBIENT_KEY) === "off") return "lite";
  } catch {
    return "auto";
  }
  return "auto";
}

export function resolveMotionMode(mode: MotionMode): ResolvedMotionMode {
  if (mode === "full") return "full";
  if (mode === "lite") return "lite";
  return detectLowPowerOrReduced().lite ? "lite" : "full";
}

export function applyMotionModeToDom(mode: MotionMode): ResolvedMotionMode {
  const resolved = resolveMotionMode(mode);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.dataset.motionPreference = mode;
    root.dataset.motionMode = resolved;
    root.dataset.ambient = resolved === "full" ? "on" : "off";
    root.classList.toggle("reduce-motion", resolved === "lite");
    if (resolved === "lite") {
      root.setAttribute("data-reduce-motion", "true");
    } else {
      root.removeAttribute("data-reduce-motion");
    }
  }
  return resolved;
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(EVENT, listener);
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  const onMq = () => {
    applyMotionModeToDom(readMotionMode());
    listener();
  };
  mq.addEventListener("change", onMq);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(EVENT, listener);
    mq.removeEventListener("change", onMq);
  };
}

export function setMotionMode(mode: MotionMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
    // Keep legacy keys synced for any older tab or boot script
    localStorage.setItem(LEGACY_AMBIENT_KEY, mode === "lite" ? "off" : "on");
    localStorage.setItem(LEGACY_REDUCE_KEY, String(mode === "lite"));
  } catch {
    // ignore storage errors
  }
  applyMotionModeToDom(mode);
  window.dispatchEvent(new Event(EVENT));
}

export function useMotionMode(): MotionMode {
  return useSyncExternalStore(subscribe, readMotionMode, () => "auto");
}

export function useResolvedMotionMode(): ResolvedMotionMode {
  return useSyncExternalStore(
    subscribe,
    () => resolveMotionMode(readMotionMode()),
    () => "full",
  );
}

// Backwards-compatible helpers for existing callers
export function setAmbientEnabled(enabled: boolean) {
  setMotionMode(enabled ? "full" : "lite");
}

export function useAmbientEnabled() {
  return useResolvedMotionMode() === "full";
}
