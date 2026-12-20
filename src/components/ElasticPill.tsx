import { useEffect, useLayoutEffect, useRef } from "react";
import { slidePill } from "@/lib/motion";

/**
 * Verdelo-style elastic sliding pill powered by staggered clip-path edges.
 * Wrap inside a `relative isolate` container and mark the active item with
 * `data-pill-active="true"`.
 */
export function ElasticPill({
  activeKey,
  className = "bg-primary",
  radius = 9999,
  leadMs = 240,
  trailMs = 560,
}: {
  activeKey: string;
  className?: string;
  radius?: number;
  leadMs?: number;
  trailMs?: number;
}) {
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    const pill = pillRef.current;
    const container = pill?.parentElement;
    if (!pill || !container) return;

    const target = container.querySelector<HTMLElement>('[data-pill-active="true"]');
    if (!target) {
      pill.style.opacity = "0";
      return;
    }

    slidePill(pill, target, {
      radius,
      leadMs,
      trailMs,
      immediate: !mountedRef.current,
    });
    mountedRef.current = true;
  }, [activeKey, radius, leadMs, trailMs]);

  useEffect(() => {
    const pill = pillRef.current;
    const container = pill?.parentElement;
    if (!pill || !container) return;

    const sync = () => {
      const target = container.querySelector<HTMLElement>('[data-pill-active="true"]');
      if (target) slidePill(pill, target, { radius, immediate: true });
    };

    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(container);
    window.addEventListener("resize", sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [radius]);

  return (
    <span
      ref={pillRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 -z-10 ${className}`}
      style={{ opacity: 0 }}
    />
  );
}
