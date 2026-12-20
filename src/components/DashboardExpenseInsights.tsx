import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ReceiptText } from "lucide-react";
import {
  CATEGORY_CONFIG,
  getExpenseCategory,
  type ExpenseCategory,
} from "@/components/CategoryIcon";
import { getCleanExpenseDescription } from "@/lib/api";
import type { Expense } from "@/lib/app-types";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/currency";

const ExpenseDetails = lazy(() =>
  import("@/components/ActivityExpenseDetailsModal").then((m) => ({
    default: m.ActivityExpenseDetailsModal,
  })),
);

type LoadState = "loading" | "error" | "ready";
const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });

function getSpendingSummary(expenses: Expense[]) {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + 1);
  const starts = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(end);
    date.setDate(date.getDate() - (6 - index) * 5);
    return date;
  });
  const buckets = starts.map((date) => ({ date, amount: 0 }));
  const categories = new Map<ExpenseCategory, number>();
  let total = 0;
  for (const expense of expenses) {
    const date = new Date(expense.created_at);
    const amount = Number(expense.amount);
    if (
      Number.isNaN(date.getTime()) ||
      date < starts[0] ||
      date >= end ||
      !Number.isFinite(amount) ||
      amount <= 0
    )
      continue;
    const index = starts.findIndex(
      (start, i) => date >= start && (i === starts.length - 1 || date < starts[i + 1]),
    );
    if (index < 0) continue;
    buckets[index].amount += amount;
    total += amount;
    const category = getExpenseCategory(expense.description);
    categories.set(category, (categories.get(category) ?? 0) + amount);
  }
  return {
    buckets,
    total,
    categories: [...categories].sort((a, b) => b[1] - a[1]).slice(0, 3),
    peak: Math.max(0, ...buckets.map((bucket) => bucket.amount)),
  };
}

export function SpendingCard({
  expenses,
  state,
  retry,
}: {
  expenses: Expense[];
  state: LoadState;
  retry: () => void;
}) {
  const summary = useMemo(() => getSpendingSummary(expenses), [expenses]);
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const active = hovered ?? selected;
  const activeBucket = active === null ? undefined : summary.buckets[active];
  const rangeEnd = activeBucket ? new Date(activeBucket.date) : null;
  if (rangeEnd) rangeEnd.setDate(rangeEnd.getDate() + 4);
  return (
    <section
      className="glass-panel motion-surface dashboard-insight-card"
      aria-label="Group spending"
    >
      <div className="insight-heading">
        <div>
          <h2>Group spending</h2>
          <p>Last 30 days</p>
        </div>
        <span className="insight-badge">Group totals</span>
      </div>
      {state === "loading" ? (
        <p className="insight-empty">Loading spending…</p>
      ) : state === "error" ? (
        <div className="insight-empty">
          Spending could not be loaded.{" "}
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : (
        <>
          <p className="insight-total whitespace-nowrap tabular-nums">
            {formatCurrency(summary.total)}
          </p>
          <div
            className="spending-chart"
            role="group"
            aria-label="Spending in five-day periods"
            onPointerLeave={() => setHovered(null)}
          >
            {summary.buckets.map((bucket, index) => (
              <button
                type="button"
                className="spending-column"
                key={bucket.date.toISOString()}
                aria-label={`Five days from ${shortDate.format(bucket.date)}: ${formatCurrency(bucket.amount)}`}
                aria-pressed={selected === index}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setHovered(index);
                }}
                onFocus={() => setHovered(index)}
                onBlur={() => setHovered(null)}
                onClick={() => setSelected((previous) => (previous === index ? null : index))}
              >
                <span
                  className="spending-bar"
                  style={{
                    height: `${summary.peak ? (bucket.amount / summary.peak) * 100 : 0}%`,
                    animationDelay: `${index * 45}ms`,
                  }}
                />
              </button>
            ))}
          </div>
          <div className="chart-range">
            {activeBucket && rangeEnd ? (
              <>
                <span>
                  {shortDate.format(activeBucket.date)} – {shortDate.format(rangeEnd)}
                </span>
                <span className="whitespace-nowrap font-semibold text-foreground">
                  {formatCurrency(activeBucket.amount)}
                </span>
              </>
            ) : (
              <>
                <span>{shortDate.format(summary.buckets[0].date)}</span>
                <span>Today</span>
              </>
            )}
          </div>
          {summary.categories.length > 0 ? (
            <div className="category-legend">
              {summary.categories.map(([category, amount]) => (
                <div key={category} className="category-legend-row">
                  <span className="category-dot" data-category={category} />
                  <span className="min-w-0 flex-1">{CATEGORY_CONFIG[category].label}</span>
                  <span className="whitespace-nowrap font-semibold tabular-nums">
                    {formatCurrency(amount)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="insight-empty">No group expenses in this period.</p>
          )}
          <p className="insight-note">
            Group totals · up to 100 latest expenses. Categories inferred from descriptions.
          </p>
        </>
      )}
    </section>
  );
}

export function RecentExpensesCard({
  expenses,
  groupNames,
  state,
  userId,
  pendingCount,
}: {
  expenses: Expense[];
  groupNames: Map<string, string>;
  state: LoadState;
  userId: string;
  pendingCount: number;
}) {
  const [selected, setSelected] = useState<Expense | null>(null);
  return (
    <section
      className="glass-panel motion-surface dashboard-insight-card"
      aria-label="Recent expenses"
    >
      <div className="insight-heading">
        <div>
          <h2>Recent expenses</h2>
          <p>Across your groups</p>
        </div>
        <Link to="/app/activity" className="insight-link" aria-label="View activity">
          <ArrowUpRight size={18} />
        </Link>
      </div>
      {state === "loading" ? (
        <p className="insight-empty">Loading expenses…</p>
      ) : state === "error" ? (
        <p className="insight-empty">Recent expenses could not be loaded.</p>
      ) : expenses.length === 0 ? (
        <p className="insight-empty">No shared expenses yet.</p>
      ) : (
        <div className="recent-expense-list">
          {expenses.slice(0, 4).map((expense) => {
            const category = getExpenseCategory(expense.description);
            const Icon = CATEGORY_CONFIG[category].icon;
            return (
              <button
                type="button"
                key={expense.id}
                className="recent-expense-row"
                onClick={() => setSelected(expense)}
              >
                <span className="recent-expense-icon" data-category={category}>
                  <Icon size={18} />
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate font-semibold">
                    {getCleanExpenseDescription(expense.description)}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {groupNames.get(expense.group_id)} ·{" "}
                    {shortDate.format(new Date(expense.created_at))}
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">
                  {formatCurrency(Number(expense.amount))}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="recent-card-footer">
        <Link to="/app/activity" className="text-sm font-semibold text-primary">
          Activity · {pendingCount} pending
        </Link>
        <Link to="/app/settle" className="text-sm font-semibold text-muted-foreground">
          Settle Up
        </Link>
      </div>
      {selected && (
        <Suspense fallback={null}>
          <ExpenseDetails
            open={!!selected}
            onOpenChange={(open) => {
              if (!open) setSelected(null);
            }}
            expense={selected}
            currentUserId={userId}
          />
        </Suspense>
      )}
    </section>
  );
}
