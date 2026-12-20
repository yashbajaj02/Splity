import { useQueryClient } from "@tanstack/react-query";
import { useCachedQuery } from "./use-cached-query";
import { setCachedData } from "@/lib/offline-db";
import {
  getMyGroups,
  getGroupMembers,
  getGroupExpenses,
  getGroupDebtTransfers,
  getSplitsForGroup,
  getProfilesByIds,
} from "@/lib/api";
import type { DebtTransfer, Expense, ExpenseSplit, Group, Profile } from "@/lib/app-types";
import { computePairwiseDebts } from "@/lib/debt";

export interface Balance {
  profile: Profile | undefined;
  counterpartyId: string;
  settlementGroupId: string | null;
  settlementGroupName: string | null;
  amount: number;
}

export function useSettleBalances(userId: string, preloadedGroups?: Group[]) {
  const queryClient = useQueryClient();

  return useCachedQuery(`settle:${userId}`, {
    queryKey: ["settle", userId] as const,
    queryFn: async () => {
      // Reuse preloaded groups or existing React Query cache to avoid duplicate network roundtrips
      const cachedGroups =
        preloadedGroups ?? queryClient.getQueryData<Group[]>(["my-groups", userId]);
      const groups = cachedGroups !== undefined ? cachedGroups : await getMyGroups(userId);
      if (!groups || groups.length === 0) {
        const emptyResult = { iOwe: [], owedToMe: [], groupBalances: {} as Record<string, number> };
        setCachedData(`settle:${userId}`, emptyResult).catch(() => {});
        return emptyResult;
      }

      // Parallelize fetching expenses, splits, debt transfers, and members for all groups concurrently
      const [expenseArrays, splitsArrays, transferArrays, memberArrays] = await Promise.all([
        Promise.all(groups.map((g) => getGroupExpenses(g.id))),
        Promise.all(groups.map((g) => getSplitsForGroup(g.id))),
        Promise.all(groups.map((g) => getGroupDebtTransfers(g.id))),
        Promise.all(
          groups.map(async (group) => ({
            group,
            members: await getGroupMembers(group.id),
          })),
        ),
      ]);

      const allExpenses: Expense[] = expenseArrays.flat();
      const splits = splitsArrays.flat();
      const allDebtTransfers: DebtTransfer[] = transferArrays.flat();

      const splitsByExpense: Record<string, ExpenseSplit[]> = {};
      for (const s of splits) {
        (splitsByExpense[s.expense_id] ??= []).push(s);
      }

      const pairwiseDebts = computePairwiseDebts(allExpenses, splitsByExpense, allDebtTransfers);

      const iOwe = pairwiseDebts
        .filter((d) => d.from === userId)
        .map((d) => ({ counterpartyId: d.to, amount: d.amount }));
      const owedToMe = pairwiseDebts
        .filter((d) => d.to === userId)
        .map((d) => ({ counterpartyId: d.from, amount: d.amount }));

      const ids = Array.from(new Set([...iOwe, ...owedToMe].map((x) => x.counterpartyId)));
      const profiles = await getProfilesByIds(ids);
      const pmap = new Map(profiles.map((p) => [p.id, p]));

      const groupInfoByCounterparty = new Map<string, { id: string; name: string }>();
      for (const { group, members } of memberArrays) {
        const acceptedIds = new Set(
          members.filter((m) => m.status === "accepted").map((m) => m.user_id),
        );
        if (!acceptedIds.has(userId)) continue;
        for (const id of ids) {
          if (acceptedIds.has(id) && !groupInfoByCounterparty.has(id)) {
            groupInfoByCounterparty.set(id, { id: group.id, name: group.name });
          }
        }
      }

      // Derive per-group net amounts from the same records used for the overall balance.
      const groupBalances: Record<string, number> = {};
      groups.forEach((group, index) => {
        const groupExpenses = expenseArrays[index];
        const expenseIds = new Set(groupExpenses.map((expense) => expense.id));
        const groupSplits: Record<string, ExpenseSplit[]> = {};
        for (const split of splitsArrays[index]) {
          if (expenseIds.has(split.expense_id)) (groupSplits[split.expense_id] ??= []).push(split);
        }
        const debts = computePairwiseDebts(groupExpenses, groupSplits, transferArrays[index]);
        groupBalances[group.id] = debts.reduce(
          (net, debt) =>
            net + (debt.to === userId ? debt.amount : 0) - (debt.from === userId ? debt.amount : 0),
          0,
        );
      });

      const result = {
        groupBalances,
        iOwe: iOwe.map<Balance>((x) => {
          const g = groupInfoByCounterparty.get(x.counterpartyId);
          return {
            ...x,
            profile: pmap.get(x.counterpartyId),
            settlementGroupId: g?.id ?? null,
            settlementGroupName: g?.name ?? null,
          };
        }),
        owedToMe: owedToMe.map<Balance>((x) => {
          const g = groupInfoByCounterparty.get(x.counterpartyId);
          return {
            ...x,
            profile: pmap.get(x.counterpartyId),
            settlementGroupId: g?.id ?? null,
            settlementGroupName: g?.name ?? null,
          };
        }),
      };

      setCachedData(`settle:${userId}`, result).catch(() => {});
      return result;
    },
    enabled: !!userId,
  });
}
