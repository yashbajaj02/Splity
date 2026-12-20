import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeftRight } from "lucide-react";
import { formatCurrency } from "@/lib/currency";

export function BalanceAmount({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    if (reduced || document.documentElement.classList.contains("reduce-motion")) {
      current.current = value;
      setDisplay(value);
      return;
    }
    const controls = animate(current.current, value, {
      duration: 0.55,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (n) => {
        current.current = n;
        setDisplay(n);
      },
    });
    return () => controls.stop();
  }, [value, reduced]);
  return (
    <span className="tabular-nums whitespace-nowrap">{formatCurrency(Math.abs(display))}</span>
  );
}

export function BalanceCard({
  totalOwe,
  totalOwed,
  isLoading = false,
  footer,
  className = "",
}: {
  totalOwe: number;
  totalOwed: number;
  isLoading?: boolean;
  footer?: ReactNode;
  className?: string;
}) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const reduced = useReducedMotion();
  const net = totalOwed - totalOwe;
  const total = totalOwe + totalOwed;
  const ratio = total > 0 ? totalOwe / total : 0;
  const instant =
    reduced ||
    (typeof document !== "undefined" &&
      document.documentElement.classList.contains("reduce-motion"));
  if (isLoading)
    return (
      <div className={`glass-panel min-h-60 animate-pulse p-6 ${className}`}>
        <div className="h-4 w-32 rounded bg-secondary" />
      </div>
    );
  return (
    <section className={`glass-panel motion-surface flex flex-col p-5 sm:p-6 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Net balance overview
        </h2>
        <button
          type="button"
          onClick={() => setShowBreakdown(!showBreakdown)}
          className="glass-pill flex h-10 w-10 items-center justify-center text-muted-foreground"
          aria-label="Toggle balance breakdown"
          aria-pressed={showBreakdown}
        >
          <ArrowLeftRight size={17} />
        </button>
      </div>
      <p
        className={`mt-1 font-display text-4xl font-semibold tracking-tight tabular-nums ${net < 0 ? "text-warning" : "text-primary"}`}
      >
        {net < -0.005 ? "−" : net > 0.005 ? "+" : ""}
        <BalanceAmount value={net} />
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {net < -0.005 ? "You owe" : net > 0.005 ? "You are owed" : "All settled up"}
      </p>
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          key={showBreakdown ? "detail" : "tiles"}
          initial={{ opacity: 0, y: instant ? 0 : 5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: instant ? 0 : 0.16 }}
        >
          {showBreakdown ? (
            <div className="mt-5 space-y-2 rounded-2xl bg-[var(--surface-tint)] p-4 text-sm">
              <div className="flex justify-between">
                <span>You owe</span>
                <span className="text-warning">
                  <BalanceAmount value={totalOwe} />
                </span>
              </div>
              <div className="flex justify-between">
                <span>Owed to you</span>
                <span className="text-primary">
                  <BalanceAmount value={totalOwed} />
                </span>
              </div>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-warning/20 bg-warning/10 p-3">
                <p className="text-xs text-muted-foreground">You owe</p>
                <p className="mt-1 font-display text-lg font-semibold text-warning">
                  <BalanceAmount value={totalOwe} />
                </p>
              </div>
              <div className="rounded-2xl border border-primary/20 bg-primary/10 p-3">
                <p className="text-xs text-muted-foreground">Owed to you</p>
                <p className="mt-1 font-display text-lg font-semibold text-primary">
                  <BalanceAmount value={totalOwed} />
                </p>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      <div
        role="img"
        aria-label={`You owe ${formatCurrency(totalOwe)}, owed to you ${formatCurrency(totalOwed)}`}
        className="mt-5 flex h-2 overflow-hidden rounded-full bg-secondary ring-1 ring-inset ring-border"
      >
        <motion.span
          className="h-full bg-warning"
          style={{ transformOrigin: "left" }}
          initial={{ scaleX: instant ? 1 : 0 }}
          animate={{ scaleX: 1, width: `${ratio * 100}%` }}
          transition={{ duration: instant ? 0 : 0.65, ease: [0.22, 1, 0.36, 1] }}
        />
        <motion.span
          className="h-full bg-primary"
          style={{ transformOrigin: "left" }}
          initial={{ scaleX: instant ? 1 : 0 }}
          animate={{ scaleX: 1, width: `${total ? (1 - ratio) * 100 : 0}%` }}
          transition={{ duration: instant ? 0 : 0.65, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
        {total > 0 ? (
          <>
            <span>{Math.round(ratio * 100)}% you owe</span>
            <span>{Math.round((1 - ratio) * 100)}% owed to you</span>
          </>
        ) : (
          <span>Everything is balanced</span>
        )}
      </div>
      {footer && <div className="mt-auto pt-5">{footer}</div>}
    </section>
  );
}
