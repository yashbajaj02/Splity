import { useEffect } from "react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { getMyGroups } from "@/lib/api";

import { useCachedQuery } from "./use-cached-query";

export function useSupabaseRealtime(userId: string | undefined) {
  const queryClient = useQueryClient();

  const { data: groups } = useCachedQuery(`groups:${userId ?? ""}`, {
    queryKey: ["my-groups", userId] as const,
    queryFn: () => (userId ? getMyGroups(userId) : Promise.resolve([])),
    enabled: !!userId,
  });

  useEffect(() => {
    if (!userId) return;

    const channels: ReturnType<typeof supabase.channel>[] = [];

    const globalChannel = supabase
      .channel("schema-db-changes-global")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_members", filter: `user_id=eq.${userId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
          queryClient.invalidateQueries({ queryKey: ["my-expenses", userId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["notifications", userId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `sender_id=eq.${userId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["notifications", userId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friend_requests",
          filter: `recipient_id=eq.${userId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["friend-requests", userId] });
          queryClient.invalidateQueries({ queryKey: ["notifications", userId] });
          queryClient.invalidateQueries({ queryKey: ["friends", userId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friend_requests",
          filter: `sender_id=eq.${userId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["friend-requests", userId] });
          queryClient.invalidateQueries({ queryKey: ["friends", userId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friends",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["friends", userId] });
        },
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "expense_splits" }, () => {
        queryClient.invalidateQueries({ queryKey: ["group-splits"] });
        queryClient.invalidateQueries({ queryKey: ["settle", userId] });
        queryClient.invalidateQueries({ queryKey: ["expense-breakdown"] });
        queryClient.invalidateQueries({ queryKey: ["qr-expense-breakdown"] });
      })
      .subscribe();

    channels.push(globalChannel);

    if (groups) {
      for (const group of groups) {
        const groupChannel = supabase
          .channel(`schema-db-changes-${group.id}`)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "expenses", filter: `group_id=eq.${group.id}` },
            () => {
              queryClient.invalidateQueries({ queryKey: ["group-expenses", group.id] });
              queryClient.invalidateQueries({ queryKey: ["my-expenses", userId] });
              queryClient.invalidateQueries({ queryKey: ["group-splits", group.id] });
              queryClient.invalidateQueries({ queryKey: ["settle", userId] });
              queryClient.invalidateQueries({ queryKey: ["expense-breakdown"] });
              queryClient.invalidateQueries({ queryKey: ["qr-expense-breakdown"] });
            },
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "debt_transfers",
              filter: `group_id=eq.${group.id}`,
            },
            () => {
              queryClient.invalidateQueries({ queryKey: ["group-debt-transfers", group.id] });
              queryClient.invalidateQueries({ queryKey: ["settle", userId] });
              queryClient.invalidateQueries({ queryKey: ["expense-breakdown"] });
              queryClient.invalidateQueries({ queryKey: ["qr-expense-breakdown"] });
            },
          )
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "groups",
              filter: `id=eq.${group.id}`,
            },
            () => {
              queryClient.invalidateQueries({ queryKey: ["group", group.id] });
              queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
            },
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "group_members",
              filter: `group_id=eq.${group.id}`,
            },
            () => {
              queryClient.invalidateQueries({ queryKey: ["group-members", group.id] });
            },
          )
          .subscribe();
        channels.push(groupChannel);
      }
    }

    return () => {
      channels.forEach((c) => supabase.removeChannel(c));
    };
  }, [userId, queryClient, groups]);
}
