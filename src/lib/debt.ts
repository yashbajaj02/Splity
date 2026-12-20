import type { DebtTransfer, Expense, ExpenseSplit, PairwiseDebt } from "./app-types";
import { DEFAULT_CURRENCY, formatCurrency as formatAmount } from "./currency.ts";

function normalizeAmount(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function computePairwiseDebts(
  expenses: Expense[],
  splitsByExpense: Record<string, ExpenseSplit[]>,
  debtTransfers: DebtTransfer[] = [],
): PairwiseDebt[] {
  const pairBalances = new Map<string, number>();

  for (const expense of expenses) {
    const splits = splitsByExpense[expense.id] ?? [];
    for (const split of splits) {
      const owed = Number(split.amount_owed);
      if (owed <= 0 || split.user_id === expense.paid_by) continue;
      const key = `${split.user_id}->${expense.paid_by}`;
      pairBalances.set(key, (pairBalances.get(key) ?? 0) + owed);
    }
  }

  for (const transfer of debtTransfers) {
    const amount = Number(transfer.amount);
    if (amount <= 0) continue;
    const { middle_user_id: middle, creditor_id: creditor, new_debtor_id: newDebtor } = transfer;
    if (middle === creditor || middle === newDebtor || newDebtor === creditor) continue;

    // 1. Subtract amount from middle_user_id -> creditor_id
    const mcKey = `${middle}->${creditor}`;
    pairBalances.set(mcKey, (pairBalances.get(mcKey) ?? 0) - amount);

    // 2. Subtract amount from new_debtor_id -> middle_user_id
    const nmKey = `${newDebtor}->${middle}`;
    pairBalances.set(nmKey, (pairBalances.get(nmKey) ?? 0) - amount);

    // 3. Add amount to new_debtor_id -> creditor_id
    const ncKey = `${newDebtor}->${creditor}`;
    pairBalances.set(ncKey, (pairBalances.get(ncKey) ?? 0) + amount);
  }

  const normalizedPairs = new Map<string, number>();
  for (const [key, amount] of pairBalances.entries()) {
    const [from, to] = key.split("->");
    const reverseKey = `${to}->${from}`;
    const reverseAmount = pairBalances.get(reverseKey) ?? 0;
    if (normalizedPairs.has(key) || normalizedPairs.has(reverseKey)) continue;

    const net = normalizeAmount(amount - reverseAmount);
    if (net > 0.009) normalizedPairs.set(key, net);
    else if (net < -0.009) normalizedPairs.set(reverseKey, Math.abs(net));
  }

  return Array.from(normalizedPairs.entries())
    .map(([key, amount]) => {
      const [from, to] = key.split("->");
      return { from, to, amount: normalizeAmount(amount) };
    })
    .sort((left, right) => right.amount - left.amount);
}

export function formatCurrency(amount: number, currency = DEFAULT_CURRENCY): string {
  return formatAmount(amount, currency);
}
