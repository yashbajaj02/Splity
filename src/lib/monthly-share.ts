import type { Expense, ExpenseSplit } from "./app-types";

export type MonthlyShareExpense = Expense & {
  personalShare: number;
};

export function getCalendarMonthKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getCalendarMonthBounds(monthKey: string): { start: Date; end: Date } {
  const [yearText, monthText] = monthKey.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(monthIndex) ||
    monthIndex < 0 ||
    monthIndex > 11
  ) {
    const now = new Date();
    return {
      start: new Date(now.getFullYear(), now.getMonth(), 1),
      end: new Date(now.getFullYear(), now.getMonth() + 1, 1),
    };
  }
  return {
    start: new Date(year, monthIndex, 1),
    end: new Date(year, monthIndex + 1, 1),
  };
}

export function shiftCalendarMonth(monthKey: string, offset: number): string {
  const { start } = getCalendarMonthBounds(monthKey);
  start.setMonth(start.getMonth() + offset);
  return getCalendarMonthKey(start);
}

export function formatCalendarMonth(monthKey: string): string {
  const { start } = getCalendarMonthBounds(monthKey);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
  }).format(start);
}

function roundCents(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function calculatePersonalMonthlyShare(
  expenses: Expense[],
  splits: ExpenseSplit[],
  userId: string,
  monthKey: string,
): MonthlyShareExpense[] {
  const { start, end } = getCalendarMonthBounds(monthKey);
  const userShareByExpense = new Map<string, number>();

  for (const split of splits) {
    if (split.user_id !== userId) continue;
    const amount = Number(split.amount_owed);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    userShareByExpense.set(
      split.expense_id,
      roundCents((userShareByExpense.get(split.expense_id) ?? 0) + amount),
    );
  }

  return expenses.flatMap((expense) => {
    const createdAt = new Date(expense.created_at);
    const personalShare = userShareByExpense.get(expense.id) ?? 0;
    if (
      Number.isNaN(createdAt.getTime()) ||
      createdAt < start ||
      createdAt >= end ||
      personalShare <= 0
    ) {
      return [];
    }
    return [{ ...expense, personalShare }];
  });
}
