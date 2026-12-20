// Verdelo-inspired liquid clip-path pill animation (leading edge leads, trailing edge catches up).
// Dependency-free requestAnimationFrame implementation that respects prefers-reduced-motion.

export type PillEdges = { t: number; r: number; b: number; l: number };

type PillHost = HTMLElement & {
  __pillState?: PillEdges;
  __pillFrame?: number;
};

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function isReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.classList.contains("reduce-motion") ||
    document.documentElement.dataset.motionMode === "lite"
  );
}

function measureEdges(box: HTMLElement, target: HTMLElement): PillEdges {
  const boxRect = box.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  return {
    t: Math.max(0, targetRect.top - boxRect.top),
    l: Math.max(0, targetRect.left - boxRect.left),
    r: Math.max(0, boxRect.right - targetRect.right),
    b: Math.max(0, boxRect.bottom - targetRect.bottom),
  };
}

function formatClip(e: PillEdges, radius: number): string {
  return `inset(${e.t.toFixed(2)}px ${e.r.toFixed(2)}px ${e.b.toFixed(2)}px ${e.l.toFixed(2)}px round ${radius}px)`;
}

export function slidePill(
  pill: HTMLElement,
  target: HTMLElement,
  options?: { radius?: number; leadMs?: number; trailMs?: number; immediate?: boolean },
): void {
  const host = pill as PillHost;
  const box = pill.parentElement;
  if (!box) return;

  const radius = options?.radius ?? 9999;
  const leadMs = options?.leadMs ?? 240;
  const trailMs = options?.trailMs ?? 560;
  const to = measureEdges(box, target);

  if (host.__pillFrame) {
    cancelAnimationFrame(host.__pillFrame);
    host.__pillFrame = undefined;
  }

  const from = host.__pillState;
  if (!from || options?.immediate || isReducedMotion()) {
    host.__pillState = { ...to };
    pill.style.clipPath = formatClip(to, radius);
    pill.style.opacity = "1";
    return;
  }

  const dy = to.t - from.t;
  const dx = to.l - from.l;

  // Vertical leading/trailing edges (sidebar or 2x2 grid rows)
  const vLead: keyof PillEdges = dy >= 0 ? "b" : "t";
  const vTrail: keyof PillEdges = dy >= 0 ? "t" : "b";
  // Horizontal leading/trailing edges (bottom nav, tabs, segmented controls)
  const hLead: keyof PillEdges = dx >= 0 ? "r" : "l";
  const hTrail: keyof PillEdges = dx >= 0 ? "l" : "r";

  const dur: Record<keyof PillEdges, number> = {
    t: Math.abs(dy) > 2 ? (vLead === "t" ? leadMs : trailMs) : leadMs,
    b: Math.abs(dy) > 2 ? (vLead === "b" ? leadMs : trailMs) : leadMs,
    l: Math.abs(dx) > 2 ? (hLead === "l" ? leadMs : trailMs) : leadMs,
    r: Math.abs(dx) > 2 ? (hLead === "r" ? leadMs : trailMs) : leadMs,
  };
  // When moving vertically/horizontally on a single axis, keep orthogonal edges snapped cleanly.
  if (Math.abs(dx) <= 2) {
    dur.l = leadMs;
    dur.r = leadMs;
  }
  if (Math.abs(dy) <= 2) {
    dur.t = leadMs;
    dur.b = leadMs;
  }
  // Never leave unused edge delayed
  void vTrail;
  void hTrail;

  const startState: PillEdges = { ...from };
  const startTime = performance.now();
  const maxDur = Math.max(leadMs, trailMs);
  pill.style.opacity = "1";

  const tick = (now: number) => {
    const elapsed = now - startTime;
    const next: PillEdges = {
      t: startState.t + (to.t - startState.t) * easeOutQuart(Math.min(1, elapsed / dur.t)),
      r: startState.r + (to.r - startState.r) * easeOutQuart(Math.min(1, elapsed / dur.r)),
      b: startState.b + (to.b - startState.b) * easeOutQuart(Math.min(1, elapsed / dur.b)),
      l: startState.l + (to.l - startState.l) * easeOutQuart(Math.min(1, elapsed / dur.l)),
    };
    host.__pillState = next;
    pill.style.clipPath = formatClip(next, radius);
    if (elapsed < maxDur) {
      host.__pillFrame = requestAnimationFrame(tick);
    } else {
      host.__pillState = { ...to };
      pill.style.clipPath = formatClip(to, radius);
      host.__pillFrame = undefined;
    }
  };

  host.__pillFrame = requestAnimationFrame(tick);
}
