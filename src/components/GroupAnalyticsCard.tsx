import { useMemo, useState } from "react";
import { BarChart3, ChevronLeft, ChevronRight } from "lucide-react";
import { getCleanExpenseDescription, isSettlementExpense } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import type { Expense, ExpenseSplit } from "@/lib/app-types";

const INDIA_TIME_ZONE = "Asia/Kolkata";
const monthPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: INDIA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
});
const monthLabelFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: INDIA_TIME_ZONE,
  month: "long",
  year: "numeric",
});

function getIndiaMonthKey(date = new Date()): string {
  const parts = Object.fromEntries(
    monthPartsFormatter.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}`;
}

function getMonthBounds(monthKey: string): { start: Date; end: Date } {
  const [yearText, monthText] = monthKey.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex)) {
    return getMonthBounds(getIndiaMonthKey());
  }

  return {
    start: new Date(Date.UTC(year, monthIndex, 1, -5, -30)),
    end: new Date(Date.UTC(year, monthIndex + 1, 1, -5, -30)),
  };
}

function shiftMonth(monthKey: string, offset: number): string {
  const [yearText, monthText] = monthKey.split("-");
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

type MonthlyAnalytics = {
  expenseCount: number;
  groupTotal: number;
  myPaid: number;
  myShare: number;
  reimbursed: number;
  paidBack: number;
  stillOwed: number;
};

function calculateMonthlyAnalytics(
  expenses: Expense[],
  splits: ExpenseSplit[],
  currentUserId: string,
  monthKey: string,
): MonthlyAnalytics {
  const { start, end } = getMonthBounds(monthKey);
  const monthlyExpenses = expenses.filter((expense) => {
    const createdAt = new Date(expense.created_at);
    return !Number.isNaN(createdAt.getTime()) && createdAt >= start && createdAt < end;
  });
  const regularExpenses = monthlyExpenses.filter(
    (expense) => !isSettlementExpense(getCleanExpenseDescription(expense.description)),
  );
  const regularExpenseIds = new Set(regularExpenses.map((expense) => expense.id));
  const splitsByExpense = new Map<string, ExpenseSplit[]>();
  for (const split of splits) {
    if (!monthlyExpenses.some((expense) => expense.id === split.expense_id)) continue;
    const expenseSplits = splitsByExpense.get(split.expense_id) ?? [];
    expenseSplits.push(split);
    splitsByExpense.set(split.expense_id, expenseSplits);
  }

  const groupTotal = regularExpenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const myPaid = regularExpenses.reduce(
    (sum, expense) => (expense.paid_by === currentUserId ? sum + Number(expense.amount) : sum),
    0,
  );
  const myShare = splits.reduce(
    (sum, split) =>
      regularExpenseIds.has(split.expense_id) && split.user_id === currentUserId
        ? sum + Number(split.amount_owed)
        : sum,
    0,
  );

  let reimbursed = 0;
  let paidBack = 0;
  for (const expense of monthlyExpenses) {
    if (!isSettlementExpense(getCleanExpenseDescription(expense.description))) continue;

    const amount = Number(expense.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    if (expense.paid_by === currentUserId) {
      paidBack += amount;
      continue;
    }

    const mySettlementShare = (splitsByExpense.get(expense.id) ?? [])
      .filter((split) => split.user_id === currentUserId)
      .reduce((sum, split) => sum + Number(split.amount_owed), 0);
    reimbursed += mySettlementShare > 0 ? mySettlementShare : amount;
  }

  const stillOwed = myPaid - myShare - reimbursed + paidBack;
  return {
    expenseCount: regularExpenses.length,
    groupTotal: roundCurrency(groupTotal),
    myPaid: roundCurrency(myPaid),
    myShare: roundCurrency(myShare),
    reimbursed: roundCurrency(reimbursed),
    paidBack: roundCurrency(paidBack),
    stillOwed: roundCurrency(stillOwed),
  };
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-border/70 bg-background/20 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 whitespace-nowrap text-base font-bold tabular-nums text-foreground">
        {formatCurrency(value)}
      </p>
    </div>
  );
}

/** Monthly group total with privacy-safe personal analytics. */
export function GroupAnalyticsCard({
  expenses,
  splits,
  currentUserId,
}: {
  expenses: Expense[];
  splits: ExpenseSplit[];
  currentUserId: string;
}) {
  const [monthKey, setMonthKey] = useState(() => getIndiaMonthKey());
  const currentMonthKey = getIndiaMonthKey();
  const monthLabel = monthLabelFormatter.format(getMonthBounds(monthKey).start);
  const analytics = useMemo(
    () => calculateMonthlyAnalytics(expenses, splits, currentUserId, monthKey),
    [currentUserId, expenses, monthKey, splits],
  );

  return (
    <section className="glass-panel overflow-hidden" aria-label="Monthly group analytics">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <BarChart3 size={16} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-foreground">
              Monthly group spending
            </h2>
            <p className="text-xs text-muted-foreground">
              {analytics.expenseCount} non-settlement expense
              {analytics.expenseCount === 1 ? "" : "s"} · Asia/Kolkata
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 rounded-full border border-border bg-background/20 p-1">
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-[var(--surface-tint)] hover:text-foreground"
            onClick={() => setMonthKey((current) => shiftMonth(current, -1))}
            aria-label="View previous month"
            title="View previous month"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="min-w-[8.5rem] text-center text-xs font-semibold text-foreground">
            {monthLabel}
          </span>
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-[var(--surface-tint)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
            onClick={() => setMonthKey((current) => shiftMonth(current, 1))}
            disabled={monthKey >= currentMonthKey}
            aria-label="View next month"
            title="View next month"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className="space-y-4 border-t border-border p-4 sm:p-5">
        <div className="rounded-2xl border border-primary/20 bg-primary/10 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Total group spending
          </p>
          <p className="mt-1 whitespace-nowrap text-2xl font-bold tabular-nums text-foreground">
            {formatCurrency(analytics.groupTotal)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Shared expenses only · settlements excluded
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <Kpi label="My Paid" value={analytics.myPaid} />
          <Kpi label="My Share" value={analytics.myShare} />
          <Kpi label="Still Owed" value={analytics.stillOwed} />
        </div>

        <div className="rounded-xl border border-border/70 bg-background/15 px-3 py-2.5 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Still Owed</span> = (My Paid − My Share) −
          Reimbursed + Paid Back · Reimbursed {formatCurrency(analytics.reimbursed)} · Paid back{" "}
          {formatCurrency(analytics.paidBack)}
        </div>

        {analytics.expenseCount === 0 && (
          <p className="text-center text-xs text-muted-foreground">
            No non-settlement expenses in {monthLabel}.
          </p>
        )}
      </div>
    </section>
  );
}
