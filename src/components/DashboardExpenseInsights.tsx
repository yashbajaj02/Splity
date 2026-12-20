import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ReceiptText,
} from "lucide-react";
import {
  CATEGORY_CONFIG,
  getExpenseCategory,
  type ExpenseCategory,
} from "@/components/CategoryIcon";
import { getCleanExpenseDescription } from "@/lib/api";
import type { Expense } from "@/lib/app-types";
import type { ExpenseSplit } from "@/lib/app-types";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatCurrency } from "@/lib/currency";
import {
  calculatePersonalMonthlyShare,
  formatCalendarMonth,
  getCalendarMonthBounds,
  getCalendarMonthKey,
  shiftCalendarMonth,
  type MonthlyShareExpense,
} from "@/lib/monthly-share";

const ExpenseDetails = lazy(() =>
  import("@/components/ActivityExpenseDetailsModal").then((m) => ({
    default: m.ActivityExpenseDetailsModal,
  })),
);

type LoadState = "loading" | "error" | "ready";
type SpendingGroup = { id: string; name: string };
const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });

function getSpendingSummary(expenses: MonthlyShareExpense[], monthKey: string) {
  const { start, end } = getCalendarMonthBounds(monthKey);
  const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const buckets = Array.from({ length: Math.ceil(daysInMonth / 7) }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), 1 + index * 7);
    const endDate = new Date(
      start.getFullYear(),
      start.getMonth(),
      Math.min(daysInMonth + 1, 8 + index * 7),
    );
    return { date, endDate, amount: 0 };
  });
  const categories = new Map<ExpenseCategory, number>();
  let total = 0;
  for (const expense of expenses) {
    const date = new Date(expense.created_at);
    const amount = Number(expense.personalShare);
    if (Number.isNaN(date.getTime()) || date < start || date >= end || !Number.isFinite(amount)) {
      continue;
    }
    const index = Math.min(buckets.length - 1, Math.floor((date.getDate() - 1) / 7));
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
  splits,
  groups,
  userId,
  state,
  retry,
}: {
  expenses: Expense[];
  splits: ExpenseSplit[];
  groups: SpendingGroup[];
  userId: string;
  state: LoadState;
  retry: () => void;
}) {
  const [monthKey, setMonthKey] = useState(() => getCalendarMonthKey());
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const monthLabel = formatCalendarMonth(monthKey);
  const currentMonthKey = getCalendarMonthKey();
  const groupIds = useMemo(() => groups.map((group) => group.id), [groups]);
  const validSelectedGroupIds = useMemo(
    () => selectedGroupIds.filter((groupId) => groupIds.includes(groupId)),
    [groupIds, selectedGroupIds],
  );
  const isAllGroups =
    groupIds.length === 0 ||
    validSelectedGroupIds.length === 0 ||
    validSelectedGroupIds.length === groupIds.length;
  const activeGroupIds = isAllGroups ? groupIds : validSelectedGroupIds;
  const selectedGroupName = isAllGroups
    ? "All groups"
    : validSelectedGroupIds.length === 1
      ? (groups.find((group) => group.id === validSelectedGroupIds[0])?.name ?? "All groups")
      : `${validSelectedGroupIds.length} groups selected`;
  const activeGroupIdSet = useMemo(() => new Set(activeGroupIds), [activeGroupIds]);
  const scopedExpenses = useMemo(
    () =>
      isAllGroups ? expenses : expenses.filter((expense) => activeGroupIdSet.has(expense.group_id)),
    [activeGroupIdSet, expenses, isAllGroups],
  );
  const scopedExpenseIds = useMemo(
    () => new Set(scopedExpenses.map((expense) => expense.id)),
    [scopedExpenses],
  );
  const scopedSplits = useMemo(
    () => splits.filter((split) => scopedExpenseIds.has(split.expense_id)),
    [scopedExpenseIds, splits],
  );
  const personalExpenses = useMemo(
    () => calculatePersonalMonthlyShare(scopedExpenses, scopedSplits, userId, monthKey),
    [monthKey, scopedExpenses, scopedSplits, userId],
  );
  const summary = useMemo(
    () => getSpendingSummary(personalExpenses, monthKey),
    [monthKey, personalExpenses],
  );
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const active = hovered ?? selected;
  const activeBucket = active === null ? undefined : summary.buckets[active];
  const previousMonth = () => {
    setMonthKey((current) => shiftCalendarMonth(current, -1));
    setSelected(null);
    setHovered(null);
  };
  const nextMonth = () => {
    setMonthKey((current) => shiftCalendarMonth(current, 1));
    setSelected(null);
    setHovered(null);
  };
  const toggleGroup = (groupId: string) => {
    setSelectedGroupIds((current) => {
      const validCurrent = current.filter((id) => groupIds.includes(id));
      const currentIsAll = validCurrent.length === 0 || validCurrent.length === groupIds.length;
      const next = currentIsAll
        ? groupIds.filter((id) => id !== groupId)
        : validCurrent.includes(groupId)
          ? validCurrent.filter((id) => id !== groupId)
          : [...validCurrent, groupId];
      return next.length === groupIds.length ? groupIds : next;
    });
  };
  return (
    <section
      className="glass-panel motion-surface dashboard-insight-card"
      aria-label="My monthly spending"
    >
      <div className="insight-heading">
        <div className="min-w-0">
          <h2>My monthly spending</h2>
          <p>
            My share · {selectedGroupName} · {monthLabel}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="insight-badge min-w-0 max-w-[11rem] gap-1 px-2 font-semibold transition-colors hover:bg-[var(--surface-tint)]"
                aria-label="Filter spending by group"
              >
                <span className="min-w-0 truncate">{selectedGroupName}</span>
                <ChevronDown size={13} className="shrink-0" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">Groups</p>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="rounded-md px-2 py-1 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/10"
                    onClick={() => setSelectedGroupIds(groupIds)}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className="rounded-md px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-[var(--surface-tint)] hover:text-foreground"
                    onClick={() => setSelectedGroupIds([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1">
                {groups.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-muted-foreground">No groups available.</p>
                ) : (
                  groups.map((group) => {
                    const checked = isAllGroups || validSelectedGroupIds.includes(group.id);
                    return (
                      <label
                        key={group.id}
                        className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs transition-colors hover:bg-[var(--surface-tint)]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleGroup(group.id)}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-transparent"
                          }`}
                        >
                          {checked && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span className="min-w-0 truncate">{group.name}</span>
                      </label>
                    );
                  })
                )}
              </div>
              <p className="mt-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
                {isAllGroups ? "All groups included" : `${validSelectedGroupIds.length} selected`}
              </p>
            </PopoverContent>
          </Popover>
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-[var(--surface-tint)] hover:text-foreground"
            onClick={previousMonth}
            aria-label="View previous month"
            title="View previous month"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-[var(--surface-tint)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
            onClick={nextMonth}
            disabled={monthKey >= currentMonthKey}
            aria-label="View next month"
            title="View next month"
          >
            <ChevronRight size={15} />
          </button>
        </div>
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
          {summary.total <= 0 ? (
            <p className="insight-empty">No personal share in {monthLabel}.</p>
          ) : (
            <>
              <div
                className="spending-chart"
                role="group"
                aria-label={`My share by calendar week in ${monthLabel}`}
                onPointerLeave={() => setHovered(null)}
              >
                {summary.buckets.map((bucket, index) => (
                  <button
                    type="button"
                    className="spending-column"
                    key={bucket.date.toISOString()}
                    aria-label={`Week of ${shortDate.format(bucket.date)}: ${formatCurrency(bucket.amount)}`}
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
                {activeBucket ? (
                  <>
                    <span>
                      {shortDate.format(activeBucket.date)} –{" "}
                      {shortDate.format(activeBucket.endDate)}
                    </span>
                    <span className="whitespace-nowrap font-semibold text-foreground tabular-nums">
                      {formatCurrency(activeBucket.amount)}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{shortDate.format(summary.buckets[0].date)}</span>
                    <span>
                      {shortDate.format(summary.buckets.at(-1)?.endDate ?? summary.buckets[0].date)}
                    </span>
                  </>
                )}
              </div>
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
            </>
          )}
          <p className="insight-note">
            Personal share only (excludes what you paid for others) · {selectedGroupName} ·
            categories inferred from descriptions.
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
