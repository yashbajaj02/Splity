import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowRightLeft, Sparkles, X } from "lucide-react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

interface TourStep {
  id: string;
  targetSelector?: string;
  title: string;
  description: string;
  showExample?: boolean;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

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

/**
 * Compact visual explanation of Ram -> Shyam -> Prem ₹20 transfer.
 * Reused in both the one-time tour and the TransferDebtDialog "?" help popover.
 */
export function AutoSettleExampleCard({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "rounded-2xl bg-primary/10 border border-primary/20 p-3 space-y-2 text-[11px] text-foreground",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-destructive">You → Ram (₹20)</span>
        <span className="text-muted-foreground">and</span>
        <span className="font-semibold text-primary">Prem → You (₹20)</span>
      </div>
      <div className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-card border border-primary/25 shadow-2xs">
        <span className="font-bold text-foreground">Prem</span>
        <ArrowRight className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="px-2 py-0.5 rounded-full bg-primary text-primary-foreground font-bold text-[10px]">
          ₹20
        </span>
        <ArrowRight className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="font-bold text-foreground">Ram</span>
      </div>
      <p className="text-[10px] text-muted-foreground text-center">
        Your balance becomes <span className="font-bold text-primary">₹0.00</span> instantly.
      </p>
    </div>
  );
}

interface AutoSettleTourProps {
  userId: string;
  isAdmin: boolean;
  allowDebtTransfer: boolean;
  /** Pause/hide tour while a modal, popover, or chat view is open */
  suspended?: boolean;
  /** Optional delay after mount before showing so group header settles first */
  delayMs?: number;
}

export function AutoSettleTour({
  userId,
  isAdmin,
  allowDebtTransfer,
  suspended = false,
  delayMs = 450,
}: AutoSettleTourProps) {
  const [visible, setVisible] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);

  const steps: TourStep[] = useMemo(() => {
    if (isAdmin) {
      return [
        {
          id: "admin-menu",
          targetSelector: '[data-tour="group-more-menu"]',
          title: "New: Auto Settle Feature",
          description:
            "Tap the three-dot menu and turn ON 'Auto Settle' to let group members pass their owed debts to others.",
        },
        {
          id: "admin-settle",
          targetSelector: '[data-tour="group-settle-up"]',
          title: "Open Balances to Transfer",
          description:
            "Tap 'Settle Up' or the Balance Summary card whenever you owe someone and another member owes you.",
        },
        {
          id: "admin-example",
          title: "Pass Debt in One Tap",
          description:
            "If you owe Ram ₹20 and Prem owes you ₹20, click 'Transfer Debt' to pass ₹20 directly to Prem so Prem pays Ram!",
          showExample: true,
        },
      ];
    }

    return [
      {
        id: "member-settle",
        targetSelector: '[data-tour="group-settle-up"]',
        title: "New: Transfer Your Debt",
        description:
          "Open 'Settle Up' or Balance Summary to view who you owe and who owes you.",
      },
      {
        id: "member-example",
        title: "Click 'Transfer Debt'",
        description:
          "If you owe Ram ₹20 and Prem owes you ₹20, tap 'Transfer Debt' next to Ram's name to pass that ₹20 directly to Prem!",
        showExample: true,
      },
    ];
  }, [isAdmin]);

  const canAutoStart = !!userId && (isAdmin || allowDebtTransfer);

  // Trigger once per user after a brief settle delay
  useEffect(() => {
    if (!canAutoStart || suspended) return;
    if (hasSeenAutoSettleTour(userId)) return;

    const timer = window.setTimeout(() => {
      if (!hasSeenAutoSettleTour(userId)) {
        setStepIndex(0);
        setVisible(true);
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [canAutoStart, userId, suspended, delayMs]);

  const finishTour = useCallback(() => {
    markAutoSettleTourSeen(userId);
    setVisible(false);
    setTargetRect(null);
  }, [userId]);

  const currentStep = steps[stepIndex];
  const isLastStep = stepIndex >= steps.length - 1;

  // Measure and keep spotlight synced to target element
  const measureTarget = useCallback(() => {
    if (!visible || !currentStep?.targetSelector) {
      setTargetRect(null);
      return;
    }

    const el = document.querySelector(currentStep.targetSelector) as HTMLElement | null;
    if (!el) {
      setTargetRect(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setTargetRect(null);
      return;
    }
    const pad = 6;
    setTargetRect({
      top: Math.max(4, rect.top - pad),
      left: Math.max(4, rect.left - pad),
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
    });
  }, [visible, currentStep]);

  useEffect(() => {
    if (!visible || suspended) return;

    const el = currentStep?.targetSelector
      ? (document.querySelector(currentStep.targetSelector) as HTMLElement | null)
      : null;

    if (el) {
      const rect = el.getBoundingClientRect();
      const inView =
        rect.top >= 16 &&
        rect.left >= 16 &&
        rect.bottom <= window.innerHeight - 16 &&
        rect.right <= window.innerWidth - 16;
      if (!inView) {
        el.scrollIntoView({ behavior: "auto", block: "center", inline: "nearest" });
      }
    }

    let rafId = 0;
    const sync = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(measureTarget);
    };

    measureTarget();
    const t1 = window.setTimeout(sync, 120);
    const t2 = window.setTimeout(sync, 360);

    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    if (resizeObserver) {
      resizeObserver.observe(document.body);
      if (el) resizeObserver.observe(el);
    }

    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
    };
  }, [visible, suspended, currentStep, measureTarget]);

  // Allow Escape key to dismiss and mark as seen
  useEffect(() => {
    if (!visible || suspended) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") finishTour();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, suspended, finishTour]);

  if (!visible || suspended || !currentStep || typeof document === "undefined") {
    return null;
  }

  // Compute safe floating tooltip position inside viewport
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cardWidth = Math.min(340, vw - 32);

  let cardStyle: React.CSSProperties;
  if (!targetRect) {
    // Centered summary step
    cardStyle = {
      width: cardWidth,
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%)",
    };
  } else {
    const gap = 14;
    const estimatedHeight = currentStep.showExample ? 280 : 190;
    const spaceBelow = vh - (targetRect.top + targetRect.height);
    const placeBelow = spaceBelow >= estimatedHeight + gap || targetRect.top < estimatedHeight + gap;

    const rawTop = placeBelow
      ? targetRect.top + targetRect.height + gap
      : Math.max(16, targetRect.top - estimatedHeight - gap);

    const idealLeft = targetRect.left + targetRect.width / 2 - cardWidth / 2;
    const clampedLeft = Math.min(Math.max(16, idealLeft), vw - cardWidth - 16);

    cardStyle = {
      width: cardWidth,
      top: Math.min(Math.max(16, rawTop), vh - estimatedHeight - 16),
      left: clampedLeft,
    };
  }

  const handleNext = () => {
    if (isLastStep) {
      finishTour();
    } else {
      setStepIndex((prev) => prev + 1);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100]"
      role="dialog"
      aria-modal="true"
      aria-label="Auto Settle product tour"
    >
      {/* Backdrop: solid dim for centered card, cutout spotlight for target step */}
      {targetRect ? (
        <>
          {/* Click-blocking transparent layer */}
          <div className="fixed inset-0" onClick={finishTour} />
          {/* Highlight ring + huge shadow creating clean bg-black/50 cutout */}
          <div
            className="fixed rounded-2xl pointer-events-none ring-2 ring-primary ring-offset-2 ring-offset-background"
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
              boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.56)",
            }}
          />
        </>
      ) : (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[1px] transition-opacity duration-200"
          onClick={finishTour}
        />
      )}

      {/* Floating Tooltip Card */}
      <div
        style={cardStyle}
        className="fixed z-[101] rounded-3xl bg-card border border-border shadow-2xl p-4 sm:p-5 space-y-3 animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-[10px] font-bold text-primary uppercase tracking-wider shrink-0">
              {currentStep.showExample ? (
                <ArrowRightLeft className="w-3 h-3" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              Step {stepIndex + 1} of {steps.length}
            </span>
          </div>
          <button
            type="button"
            onClick={finishTour}
            aria-label="Close tour"
            className="p-1 -m-1 rounded-full text-muted-foreground hover:text-muted-foreground hover:bg-secondary transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <h3 className="font-display font-bold text-sm sm:text-base text-foreground leading-snug">
            {currentStep.title}
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{currentStep.description}</p>
        </div>

        {currentStep.showExample && <AutoSettleExampleCard />}

        {/* Step progress dots + actions */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5">
            {steps.map((s, idx) => (
              <span
                key={s.id}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-200",
                  idx === stepIndex ? "w-5 bg-primary" : "w-1.5 bg-secondary",
                )}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={finishTour}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="px-4 py-1.5 rounded-xl bg-primary hover:bg-primary text-primary-foreground text-xs font-bold shadow-xs active:scale-95 transition-all"
            >
              {isLastStep ? "Got it" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
