import { useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/** Reveals a section once as it enters the viewport. Content stays visible without JS. */
export function MotionReveal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<"idle" | "pending" | "visible">("idle");

  useEffect(() => {
    const element = ref.current;
    if (
      !element ||
      reduced ||
      document.documentElement.classList.contains("reduce-motion") ||
      !("IntersectionObserver" in window)
    ) {
      setPhase("visible");
      return;
    }
    // Leave sections already on screen readable during hydration.
    if (element.getBoundingClientRect().top < window.innerHeight) {
      setPhase("visible");
      return;
    }
    setPhase("pending");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPhase("visible");
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -24px 0px", threshold: 0 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [reduced]);

  return (
    <div ref={ref} data-reveal={phase} className={cn("motion-reveal", className)}>
      {children}
    </div>
  );
}
