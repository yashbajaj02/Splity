import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import {
  CATEGORY_CONFIG,
  getExpenseCategory,
  type ExpenseCategory,
} from "@/components/CategoryIcon";
import { formatCurrency } from "@/lib/debt";
import type { Expense, Group } from "@/lib/app-types";
import { cn } from "@/lib/utils";

const CATEGORY_HEX: Record<ExpenseCategory, string> = {
  food: "#E5A93C",
  utilities: "#A991E4",
  shopping: "#DB86A8",
  transport: "#69B6D6",
  entertainment: "#B18EDC",
  other: "#8C9E92",
};

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Interactive Dashboard analytics row powered strictly by real expense-sharing data:
 * 1) Category Breakdown Donut Ring (hover/click slices for exact totals & share)
 * 2) Spending by Group Horizontal Bar Chart (links directly into each group)
 */
export function DashboardAnalyticsGraphs({
  expenses,
  groups,
  groupBalances,
  state,
}: {
  expenses: Expense[];
  groups: Group[];
  groupBalances?: Record<string, number>;
  state: "loading" | "error" | "ready";
}) {
  const reduced = useReducedMotion();
  const instant =
    reduced ||
    (typeof document !== "undefined" &&
      document.documentElement.classList.contains("reduce-motion"));

  const [activeCat, setActiveCat] = useState<ExpenseCategory | null>(null);

  const categoryData = useMemo(() => {
    const map = new Map<ExpenseCategory, { amount: number; count: number }>();
    let total = 0;
    for (const e of expenses) {
      const amt = Number(e.amount);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      const cat = getExpenseCategory(e.description);
      const prev = map.get(cat) ?? { amount: 0, count: 0 };
      map.set(cat, { amount: prev.amount + amt, count: prev.count + 1 });
      total += amt;
    }
    const items = [...map.entries()]
      .map(([category, v]) => ({
        category,
        amount: v.amount,
        count: v.count,
        share: total > 0 ? v.amount / total : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
    return { items, total };
  }, [expenses]);

  const groupSpendData = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    for (const g of groups) map.set(g.id, { amount: 0, count: 0 });
    for (const e of expenses) {
      const amt = Number(e.amount);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      const prev = map.get(e.group_id);
      if (prev) {
        prev.amount += amt;
        prev.count += 1;
      }
    }
    const items = groups
      .map((g) => ({
        id: g.id,
        name: g.name,
        amount: map.get(g.id)?.amount ?? 0,
        count: map.get(g.id)?.count ?? 0,
        net: groupBalances?.[g.id] ?? null,
      }))
      .sort((a, b) => b.amount - a.amount);
    const maxAmount = Math.max(0, ...items.map((i) => i.amount));
    return { items, maxAmount };
  }, [expenses, groups, groupBalances]);

  if (state !== "ready") return null;

  const focused =
    categoryData.items.find((i) => i.category === activeCat) ?? categoryData.items[0] ?? null;

  // Build SVG arc offsets cleanly
  let runningOffset = 0;
  const segments = categoryData.items.map((item) => {
    const length = item.share * CIRCUMFERENCE;
    const seg = { ...item, length, offset: runningOffset };
    runningOffset += length;
    return seg;
  });

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* 1. Category Breakdown Donut */}
      <section
        className="glass-panel motion-surface min-w-0 p-5 sm:p-6 lg:col-span-5"
        aria-label="Category breakdown chart"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold">Category split</h2>
            <p className="text-xs text-muted-foreground">Hover or tap a slice</p>
          </div>
          <span className="insight-badge tabular-nums">{expenses.length} items</span>
        </div>

        {categoryData.total <= 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">
            Add shared expenses to see your category chart.
          </p>
        ) : (
          <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row">
            <div className="relative h-36 w-36 shrink-0">
              <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={RADIUS}
                  fill="none"
                  stroke="var(--surface-tint)"
                  strokeWidth="16"
                />
                {segments.map((seg, i) => {
                  const isActive = focused?.category === seg.category;
                  return (
                    <motion.circle
                      key={seg.category}
                      cx="70"
                      cy="70"
                      r={RADIUS}
                      fill="none"
                      stroke={CATEGORY_HEX[seg.category]}
                      strokeWidth={isActive ? 19 : 15}
                      strokeLinecap="butt"
                      strokeDasharray={`${Math.max(2, seg.length - 1.5)} ${CIRCUMFERENCE}`}
                      strokeDashoffset={-seg.offset}
                      initial={
                        instant ? false : { opacity: 0, strokeDasharray: `0 ${CIRCUMFERENCE}` }
                      }
                      animate={{
                        opacity: activeCat && !isActive ? 0.38 : 1,
                        strokeDasharray: `${Math.max(2, seg.length - 1.5)} ${CIRCUMFERENCE}`,
                      }}
                      transition={
                        instant
                          ? { duration: 0 }
                          : { duration: 0.65, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }
                      }
                      className="cursor-pointer"
                      onPointerEnter={() => setActiveCat(seg.category)}
                      onPointerLeave={() => setActiveCat(null)}
                      onClick={() =>
                        setActiveCat((prev) => (prev === seg.category ? null : seg.category))
                      }
                    />
                  );
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground truncate max-w-full">
                  {focused ? CATEGORY_CONFIG[focused.category].label.split(" ")[0] : "Total"}
                </span>
                <span className="font-display text-base font-semibold tabular-nums text-foreground">
                  {focused ? `${Math.round(focused.share * 100)}%` : "0%"}
                </span>
                <span className="text-[10px] text-muted-foreground tabular-nums">
                  {focused ? formatCurrency(focused.amount) : ""}
                </span>
              </div>
            </div>

            <div className="w-full min-w-0 flex-1 space-y-1.5">
              {categoryData.items.slice(0, 5).map((item) => {
                const isActive = focused?.category === item.category;
                return (
                  <button
                    key={item.category}
                    type="button"
                    onPointerEnter={() => setActiveCat(item.category)}
                    onPointerLeave={() => setActiveCat(null)}
                    onClick={() =>
                      setActiveCat((prev) => (prev === item.category ? null : item.category))
                    }
                    className={cn(
                      "flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition-colors",
                      isActive ? "bg-[var(--surface-hover)]" : "hover:bg-[var(--surface-tint)]",
                    )}
                  >
                    <span className="category-dot shrink-0" data-category={item.category} />
                    <span className="min-w-0 flex-1 break-words text-left font-medium leading-snug text-foreground">
                      {CATEGORY_CONFIG[item.category].label}
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-foreground">
                      {formatCurrency(item.amount)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 2. Spending by Group Horizontal Bar Chart */}
      <section
        className="glass-panel motion-surface min-w-0 p-5 sm:p-6 lg:col-span-7"
        aria-label="Spending by group chart"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold">Spending by group</h2>
            <p className="text-xs text-muted-foreground">
              Real group totals &amp; your net balance
            </p>
          </div>
          <span className="insight-badge tabular-nums">{groups.length} groups</span>
        </div>

        {groupSpendData.items.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">Create a group to compare spending.</p>
        ) : (
          <div className="mt-5 space-y-3.5">
            {groupSpendData.items.slice(0, 6).map((g, i) => {
              const pct =
                groupSpendData.maxAmount > 0 ? (g.amount / groupSpendData.maxAmount) * 100 : 0;
              return (
                <Link
                  key={g.id}
                  to="/app/group/$groupId"
                  params={{ groupId: g.id }}
                  className="group block rounded-2xl p-2 -mx-2 transition-colors hover:bg-[var(--surface-tint)]"
                >
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="min-w-0 flex-1 truncate font-semibold text-foreground group-hover:text-primary transition-colors">
                      {g.name}
                      <span className="ml-2 font-normal text-muted-foreground">
                        {g.count} expense{g.count === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatCurrency(g.amount)}
                      </span>
                      {g.net != null && Math.abs(g.net) > 0.005 && (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                            g.net < 0 ? "bg-warning/15 text-warning" : "bg-primary/15 text-primary",
                          )}
                        >
                          {g.net < 0 ? "−" : "+"}
                          {formatCurrency(Math.abs(g.net))}
                        </span>
                      )}
                      <ChevronRight size={13} className="text-muted-foreground" />
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary ring-1 ring-inset ring-border">
                    <motion.div
                      initial={instant ? false : { scaleX: 0 }}
                      animate={{ scaleX: Math.max(0, pct / 100) }}
                      transition={
                        instant
                          ? { duration: 0 }
                          : { duration: 0.65, delay: i * 0.07, ease: [0.16, 1, 0.3, 1] }
                      }
                      style={{ transformOrigin: "left" }}
                      className="h-full w-full rounded-full bg-gradient-to-r from-primary/70 to-primary"
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
