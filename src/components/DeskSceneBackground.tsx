import { useEffect, useRef, useState } from "react";

/**
 * Pixel-aligned photorealistic Day/Night Scandinavian desk background.
 * - Watches `html[data-theme]` so switching from either the header toggle
 *   or Profile -> Appearance plays a realistic physical lamp switch animation:
 *   ON = warm incandescent ignition flicker + expanding dome glow cone
 *   OFF = gentle filament afterglow decay as morning daylight returns
 * - Responsive focal framing keeps the desk lamp visible on laptop, tablet, and mobile.
 */
export function DeskSceneBackground() {
  const [mounted, setMounted] = useState(false);
  const prevThemeRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    const root = document.documentElement;
    prevThemeRef.current = root.dataset.theme ?? (root.classList.contains("dark") ? "dark" : "light");

    const isReduced = () =>
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      root.classList.contains("reduce-motion") ||
      root.dataset.motionMode === "lite";

    const observer = new MutationObserver(() => {
      const next = root.dataset.theme ?? (root.classList.contains("dark") ? "dark" : "light");
      if (next === prevThemeRef.current) return;
      prevThemeRef.current = next;

      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      if (isReduced()) {
        delete root.dataset.lampTransition;
        return;
      }

      // Restart keyframe animation cleanly on rapid toggling
      delete root.dataset.lampTransition;
      void root.offsetWidth;
      root.dataset.lampTransition = next === "dark" ? "on" : "off";

      timerRef.current = window.setTimeout(() => {
        delete root.dataset.lampTransition;
        timerRef.current = null;
      }, next === "dark" ? 950 : 720);
    });

    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      observer.disconnect();
      if (timerRef.current) window.clearTimeout(timerRef.current);
      delete root.dataset.lampTransition;
    };
  }, []);

  if (!mounted) return null;

  return (
    <div className="desk-scene" aria-hidden="true">
      {/* Real Night photograph (lamp ON) */}
      <img
        src="/desk-night.webp"
        alt=""
        decoding="async"
        className="desk-photo desk-photo-night"
      />
      {/* Soft moody night vignette to keep dark glassmorphism crisp */}
      <div className="desk-night-wash" />
      {/* Real optical bulb bloom + volumetric light cone aligned to lamp across breakpoints */}
      <div className="desk-lamp-bloom" />
      <div className="desk-lamp-spill" />

      {/* Real Day photograph (lamp OFF) */}
      <img
        src="/desk-day.webp"
        alt=""
        decoding="async"
        className="desk-photo desk-photo-day"
      />
      {/* Soft ivory daylight glaze so light-mode typography stays crisp */}
      <div className="desk-day-wash" />
    </div>
  );
}
