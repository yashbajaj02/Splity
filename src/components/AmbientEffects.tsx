import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  applyMotionModeToDom,
  readMotionMode,
  useAmbientEnabled,
  useMotionMode,
} from "@/hooks/use-ambient-preference";

type Spark = { id: number; x: number; y: number };

export function AmbientEffects() {
  const mode = useMotionMode();
  const enabled = useAmbientEnabled();
  const [sparks, setSparks] = useState<Spark[]>([]);
  const [mounted, setMounted] = useState(false);
  const nextId = useRef(0);

  useEffect(() => {
    setMounted(true);
    applyMotionModeToDom(readMotionMode());
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    applyMotionModeToDom(mode);
    if (!enabled) {
      setSparks([]);
      return;
    }
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
    let frame = 0;
    let x = 0,
      y = 0,
      targetX = 0,
      targetY = 0;
    let card: HTMLElement | null = null;
    let cardRect: DOMRect | null = null;
    let pointerX = 0,
      pointerY = 0;
    const reduced = () =>
      motion.matches ||
      root.classList.contains("reduce-motion") ||
      root.dataset.motionMode === "lite";
    const draw = () => {
      x += (targetX - x) * 0.09;
      y += (targetY - y) * 0.09;
      root.style.setProperty("--ambient-x", `${x.toFixed(2)}px`);
      root.style.setProperty("--ambient-y", `${y.toFixed(2)}px`);
      if (card && cardRect && cardRect.width && cardRect.height) {
        card.style.setProperty(
          "--card-x",
          `${(((pointerX - cardRect.left) / cardRect.width) * 100).toFixed(1)}%`,
        );
        card.style.setProperty(
          "--card-y",
          `${(((pointerY - cardRect.top) / cardRect.height) * 100).toFixed(1)}%`,
        );
      }
      frame = Math.abs(targetX - x) + Math.abs(targetY - y) > 0.1 ? requestAnimationFrame(draw) : 0;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const clearCard = () => {
      if (card) {
        delete card.dataset.ambientLit;
        card.style.removeProperty("--card-x");
        card.style.removeProperty("--card-y");
        card = null;
        cardRect = null;
      }
    };
    const reset = () => {
      targetX = 0;
      targetY = 0;
      clearCard();
      if (reduced()) {
        cancelAnimationFrame(frame);
        frame = 0;
        x = 0;
        y = 0;
        root.style.removeProperty("--ambient-x");
        root.style.removeProperty("--ambient-y");
        setSparks([]);
      } else schedule();
    };
    const move = (e: PointerEvent) => {
      if (!finePointer.matches || reduced()) return;
      targetX = (e.clientX / window.innerWidth - 0.5) * 24;
      targetY = (e.clientY / window.innerHeight - 0.5) * 20;
      schedule();
      const next =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>(".glass-panel, .apple-card, .motion-surface")
          : null;
      if (next !== card) {
        clearCard();
        card = next;
        if (card) card.dataset.ambientLit = "true";
        cardRect = card?.getBoundingClientRect() ?? null;
      }
      pointerX = e.clientX;
      pointerY = e.clientY;
    };
    const invalidateRect = () => {
      cardRect = card?.getBoundingClientRect() ?? null;
    };
    const click = (e: MouseEvent) => {
      if (reduced() || !(e.target instanceof Element)) return;
      const control = e.target.closest<HTMLElement>("button, a[href]");
      if (!control || control.matches(":disabled, [aria-disabled=true]")) return;
      const rect = control.getBoundingClientRect();
      const spark = {
        id: nextId.current++,
        x: e.detail ? e.clientX : rect.left + rect.width / 2,
        y: e.detail ? e.clientY : rect.top + rect.height / 2,
      };
      setSparks((previous) => [...previous.slice(-2), spark]);
    };
    const visibility = () => {
      root.dataset.ambientPaused = document.hidden ? "true" : "false";
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
        x = 0;
        y = 0;
        targetX = 0;
        targetY = 0;
        clearCard();
        root.style.removeProperty("--ambient-x");
        root.style.removeProperty("--ambient-y");
        setSparks([]);
      }
    };
    const observer = new MutationObserver(() => {
      if (reduced()) reset();
    });
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", invalidateRect, { passive: true, capture: true });
    window.addEventListener("resize", invalidateRect);
    document.documentElement.addEventListener("pointerleave", reset);
    document.addEventListener("click", click);
    document.addEventListener("visibilitychange", visibility);
    motion.addEventListener("change", reset);
    visibility();
    return () => {
      cancelAnimationFrame(frame);
      clearCard();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", invalidateRect, true);
      window.removeEventListener("resize", invalidateRect);
      document.documentElement.removeEventListener("pointerleave", reset);
      document.removeEventListener("click", click);
      document.removeEventListener("visibilitychange", visibility);
      motion.removeEventListener("change", reset);
      observer.disconnect();
      root.style.removeProperty("--ambient-x");
      root.style.removeProperty("--ambient-y");
      delete root.dataset.ambientPaused;
    };
  }, [enabled, mode]);

  if (!mounted || !enabled || typeof document === "undefined") return null;
  return createPortal(
    <div className="ambient-sparks" aria-hidden="true">
      {sparks.map((spark) => (
        <span
          key={spark.id}
          className="ambient-spark"
          style={{ left: spark.x, top: spark.y }}
          onAnimationEnd={(event) => {
            if (!event.nativeEvent.pseudoElement) {
              setSparks((previous) => previous.filter((item) => item.id !== spark.id));
            }
          }}
        >
          ✨
        </span>
      ))}
    </div>,
    document.body,
  );
}
