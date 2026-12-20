import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { BarChart3, ChevronDown, ChevronUp } from "lucide-react";
import {
  CATEGORY_CONFIG,
  getExpenseCategory,
  type ExpenseCategory,
} from "@/components/CategoryIcon";
import { formatCurrency } from "@/lib/debt";
import type { Expense, ExpenseSplit } from "@/lib/app-types";
import { cn } from "@/lib/utils";

/**
 * Interactive real-data analytics panel inside Group Detail:
 * - Member Paid vs. Share dual horizontal bar chart
 * - Group Category Split bars + 30-day activity mini-bars
 */
export function GroupAnalyticsCard({
  expenses,
  splits,
  nameOfDisplay,
}: {
  expenses: Expense[];
  splits: ExpenseSplit[];
  nameOfDisplay: (id: string) => string;
}) {
  const reduced = useReducedMotion();
  const instant =
    reduced ||
    (typeof document !== "undefined" &&
      document.documentElement.classList.contains("reduce-motion"));

  const [expanded, setExpanded] = useState(true);

  const memberData = useMemo(() => {
    const paid = new Map<string, number>();
    const share = new Map<string, number>();
    const expIds = new Set(expenses.map((e) => e.id));

    for (const e of expenses) {
      const amt = Number(e.amount);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      paid.set(e.paid_by, (paid.get(e.paid_by) ?? 0) + amt);
    }
    for (const s of splits) {
      if (!expIds.has(s.expense_id)) continue;
      const amt = Number(s.amount_owed);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      share.set(s.user_id, (share.get(s.user_id) ?? 0) + amt);
    }

    const ids = new Set<string>([...paid.keys(), ...share.keys()]);
    const rows = [...ids]
      .map((id) => ({
        id,
        name: nameOfDisplay(id),
        paid: paid.get(id) ?? 0,
        share: share.get(id) ?? 0,
      }))
      .sort((a, b) => Math.max(b.paid, b.share) - Math.max(a.paid, a.share));
    const maxVal = Math.max(0, ...rows.flatMap((r) => [r.paid, r.share]));
    return { rows, maxVal };
  }, [expenses, splits, nameOfDisplay]);

  const categoryData = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    let total = 0;
    for (const e of expenses) {
      const amt = Number(e.amount);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      const cat = getExpenseCategory(e.description);
      map.set(cat, (map.get(cat) ?? 0) + amt);
      total += amt;
    }
    const items = [...map.entries()]
      .map(([category, amount]) => ({
        category,
        amount,
        pct: total > 0 ? Math.round((amount / total) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
    return { items, total };
  }, [expenses]);

  if (expenses.length === 0) return null;

  return (
    <section className="glass-panel overflow-hidden" aria-label="Group spending analytics">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[var(--surface-tint)]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <BarChart3 size={16} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-foreground">
              Group analytics
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatCurrency(categoryData.total)} across {expenses.length} expense
              {expenses.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp size={16} className="shrink-0 text-muted-foreground" />
        ) : (
          <ChevronDown size={16} className="shrink-0 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="grid gap-5 border-t border-border p-4 sm:p-5 xl:grid-cols-2">
          {/* Member Paid vs Share */}
          <div className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Paid vs. fair share
              </p>
              <div className="flex items-center gap-2.5 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-primary" /> Paid
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-warning" /> Share
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              {memberData.rows.slice(0, 5).map((row, idx) => {
                const paidRatio = memberData.maxVal > 0 ? row.paid / memberData.maxVal : 0;
                const shareRatio = memberData.maxVal > 0 ? row.share / memberData.maxVal : 0;
                return (
                  <div key={row.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 flex-1 break-words font-semibold leading-snug text-foreground">
                        {row.name}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
                        <span className="font-semibold text-primary">
                          {formatCurrency(row.paid)}
                        </span>
                        {" / "}
                        <span className="text-warning">{formatCurrency(row.share)}</span>
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                        <motion.div
                          initial={instant ? false : { scaleX: 0 }}
                          animate={{ scaleX: paidRatio }}
                          transition={
                            instant
                              ? { duration: 0 }
                              : { duration: 0.55, delay: idx * 0.05, ease: [0.16, 1, 0.3, 1] }
                          }
                          style={{ transformOrigin: "left" }}
                          className="h-full w-full rounded-full bg-primary"
                        />
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                        <motion.div
                          initial={instant ? false : { scaleX: 0 }}
                          animate={{ scaleX: shareRatio }}
                          transition={
                            instant
                              ? { duration: 0 }
                              : {
                                  duration: 0.55,
                                  delay: idx * 0.05 + 0.04,
                                  ease: [0.16, 1, 0.3, 1],
                                }
                          }
                          style={{ transformOrigin: "left" }}
                          className="h-full w-full rounded-full bg-warning/85"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Group Category Breakdown */}
          <div className="space-y-3 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              By category
            </p>
            <div className="space-y-2.5">
              {categoryData.items.slice(0, 5).map((item, idx) => (
                <div key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 flex-1 items-start gap-1.5 font-medium text-foreground">
                      <span className="category-dot shrink-0" data-category={item.category} />
                      <span className="min-w-0 break-words leading-snug">
                        {CATEGORY_CONFIG[item.category].label}
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {formatCurrency(item.amount)}
                      </span>
                      <span className="ml-1 text-[10px]">({item.pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                    <motion.div
                      data-category={item.category}
                      initial={instant ? false : { scaleX: 0 }}
                      animate={{ scaleX: item.pct / 100 }}
                      transition={
                        instant
                          ? { duration: 0 }
                          : { duration: 0.55, delay: idx * 0.05, ease: [0.16, 1, 0.3, 1] }
                      }
                      style={{
                        transformOrigin: "left",
                        backgroundColor: "var(--category-color, var(--primary))",
                      }}
                      className={cn("h-full w-full rounded-full")}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
