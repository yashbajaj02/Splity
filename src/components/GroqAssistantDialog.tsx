import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles, Send, Loader2, Wrench, AlertCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getAllMyExpenses,
  getFriends,
  getMyGroups,
  getNotifications,
  getProfile,
  getProfilesByIds,
  getSplitsForGroup,
  isSettlementExpense,
} from "@/lib/api";
import type { ExpenseSplit } from "@/lib/app-types";
import { useCachedQuery } from "@/hooks/use-cached-query";
import { useSettleBalances } from "@/hooks/use-settle-balances";
import {
  executeGroqTool,
  type GroqApiResponse,
  type GroqAssistantContext,
  type GroqChatMessage,
  type GroqToolTrace,
} from "@/lib/groq-tools";
import { formatCurrency } from "@/lib/debt";
import { cn } from "@/lib/utils";
import { AssistantMarkdown } from "@/components/AssistantMarkdown";

type UiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolsUsed?: GroqToolTrace[];
  sourcesCount?: number;
  isError?: boolean;
};

const QUICK_PROMPTS = [
  "Summarize my last 30 days of spending",
  "When did I spend on cab ride & who paid?",
  "Compare spending across all my groups",
  "Who owes me and what's the best settle plan?",
];

const LOCAL_TOOL_PREVIEWS: {
  id: "get_spending_summary" | "get_balance_overview" | "suggest_settlement_plan";
  label: string;
}[] = [
  { id: "get_spending_summary", label: "Spend summary" },
  { id: "get_balance_overview", label: "Balance overview" },
  { id: "suggest_settlement_plan", label: "Settlement plan" },
];

export function GroqAssistantDialog({
  open,
  onOpenChange,
  userId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
}) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [sending, setSending] = useState(false);

  const statusQuery = useQuery({
    queryKey: ["groq-status"],
    queryFn: async (): Promise<GroqApiResponse> => {
      const res = await fetch("/api/groq");
      return (await res.json()) as GroqApiResponse;
    },
    enabled: open,
    staleTime: 60_000,
    retry: false,
  });

  // Reuse existing cached queries — zero extra Supabase schema/query changes.
  const groupsQuery = useCachedQuery(`groups:${userId}`, {
    queryKey: ["my-groups", userId] as const,
    queryFn: () => getMyGroups(userId),
    enabled: open && !!userId,
  });

  const settleQuery = useSettleBalances(userId, groupsQuery.data);

  const expensesQuery = useCachedQuery(`all_my_expenses:${userId}`, {
    queryKey: ["my-expenses", userId] as const,
    queryFn: () => getAllMyExpenses(userId),
    enabled: open && !!userId && (groupsQuery.data?.length ?? 0) > 0,
    staleTime: 60_000,
  });

  const profileQuery = useCachedQuery(`profile:${userId}`, {
    queryKey: ["profile", userId] as const,
    queryFn: () => getProfile(userId),
    enabled: open && !!userId,
    staleTime: 300_000,
  });

  const friendsQuery = useQuery({
    queryKey: ["friends", userId],
    queryFn: () => getFriends(userId),
    enabled: open && !!userId,
    staleTime: 60_000,
  });

  const notifQuery = useQuery({
    queryKey: ["notifications", userId],
    queryFn: () => getNotifications(userId),
    enabled: open && !!userId,
    staleTime: 30_000,
  });

  const groupIds = useMemo(
    () => (groupsQuery.data ?? []).map((g) => g.id).sort(),
    [groupsQuery.data],
  );

  // Reuse existing getSplitsForGroup (which caches under splits:${groupId} in IndexedDB).
  const splitsQuery = useQuery({
    queryKey: ["rag-group-splits", groupIds.join(",")],
    queryFn: async (): Promise<Record<string, ExpenseSplit[]>> => {
      const arrays = await Promise.all(groupIds.map((id) => getSplitsForGroup(id)));
      const byExpense: Record<string, ExpenseSplit[]> = {};
      for (const split of arrays.flat()) {
        (byExpense[split.expense_id] ??= []).push(split);
      }
      return byExpense;
    },
    enabled: open && groupIds.length > 0,
    staleTime: 60_000,
  });

  const profileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of expensesQuery.data ?? []) {
      if (e.paid_by) ids.add(e.paid_by);
    }
    for (const n of notifQuery.data ?? []) {
      if (n.sender_id) ids.add(n.sender_id);
    }
    for (const splits of Object.values(splitsQuery.data ?? {})) {
      for (const s of splits) {
        if (s.user_id) ids.add(s.user_id);
      }
    }
    return [...ids].sort();
  }, [expensesQuery.data, notifQuery.data, splitsQuery.data]);

  const peopleQuery = useQuery({
    queryKey: ["profiles", profileIds.join(",")],
    queryFn: () => getProfilesByIds(profileIds),
    enabled: open && profileIds.length > 0,
    staleTime: 60_000,
  });

  const context: GroqAssistantContext = useMemo(() => {
    const groupMap = new Map((groupsQuery.data ?? []).map((g) => [g.id, g.name]));
    const peopleMap = new Map(
      (peopleQuery.data ?? []).map((p) => [
        p.id,
        p.full_name?.trim() || p.username?.replace(/^@/, "").trim() || "Member",
      ]),
    );
    const nameOf = (id?: string | null) => {
      if (!id) return undefined;
      if (id === userId) return "You";
      return peopleMap.get(id) ?? "Member";
    };
    const iOwe = settleQuery.data?.iOwe ?? [];
    const owedToMe = settleQuery.data?.owedToMe ?? [];
    const p = profileQuery.data;

    return {
      totalOwe: iOwe.reduce((s, b) => s + b.amount, 0),
      totalOwed: owedToMe.reduce((s, b) => s + b.amount, 0),
      profile: p
        ? {
            name: p.full_name,
            username: p.username,
            upiId: p.upi_id,
            email: p.email,
          }
        : undefined,
      groups: (groupsQuery.data ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        allowDebtTransfer: g.allow_debt_transfer,
        netBalance: settleQuery.data?.groupBalances?.[g.id],
      })),
      balances: [
        ...iOwe.map((b) => ({
          name: b.profile?.full_name?.trim() || b.profile?.username?.trim() || "Member",
          groupName: b.settlementGroupName,
          amount: b.amount,
          direction: "i_owe" as const,
        })),
        ...owedToMe.map((b) => ({
          name: b.profile?.full_name?.trim() || b.profile?.username?.trim() || "Member",
          groupName: b.settlementGroupName,
          amount: b.amount,
          direction: "owed_to_me" as const,
        })),
      ],
      expenses: (expensesQuery.data ?? [])
        .filter((e) => groupMap.has(e.group_id))
        .slice(0, 120)
        .map((e) => {
          const rawSplits = splitsQuery.data?.[e.id];
          return {
            id: e.id,
            description: e.description,
            amount: Number(e.amount),
            groupName: groupMap.get(e.group_id) ?? "Group",
            createdAt: e.created_at,
            paidBy: nameOf(e.paid_by),
            isSettlement: isSettlementExpense(e.description),
            splits:
              rawSplits && rawSplits.length > 0
                ? rawSplits.map((s) => ({
                    name: nameOf(s.user_id) ?? "Member",
                    amount: Number(s.amount_owed),
                    ...(s.note?.trim() ? { note: s.note.trim() } : {}),
                  }))
                : undefined,
          };
        }),
      friends: (friendsQuery.data ?? []).map((f) => ({
        name: f.profile?.full_name?.trim() || f.profile?.username?.replace(/^@/, "") || "Friend",
        username: f.profile?.username,
      })),
      notifications: (notifQuery.data ?? []).slice(0, 40).map((n) => ({
        id: n.id,
        type: n.type,
        status: n.status,
        amount: n.amount,
        message: n.message,
        senderName: nameOf(n.sender_id) ?? n.sender_username,
        createdAt: n.created_at,
      })),
    };
  }, [
    groupsQuery.data,
    settleQuery.data,
    expensesQuery.data,
    profileQuery.data,
    friendsQuery.data,
    notifQuery.data,
    peopleQuery.data,
    splitsQuery.data,
    userId,
  ]);

  useEffect(() => {
    if (!open) setInput("");
  }, [open]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: UiMessage = { id: `u-${Date.now()}`, role: "user", content: trimmed };
    const nextHistory: GroqChatMessage[] = [
      ...messages.filter((m) => !m.isError).map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: trimmed },
    ];

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res = await fetch("/api/groq", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: nextHistory, context }),
      });
      const data = (await res.json()) as GroqApiResponse;

      if (!res.ok || data.error) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "assistant",
            content: data.setupHint
              ? `${data.error}\n${data.setupHint}`
              : data.error || "Request failed.",
            isError: true,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: data.reply || "No response text returned.",
            toolsUsed: data.toolsUsed,
            sourcesCount: data.sourcesCount,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: err instanceof Error ? err.message : "Could not reach /api/groq.",
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const runLocalTool = (
    toolName: "get_spending_summary" | "get_balance_overview" | "suggest_settlement_plan",
    label: string,
  ) => {
    const result = executeGroqTool(toolName, {}, context) as Record<string, unknown>;
    let summary = "";
    if (toolName === "get_spending_summary") {
      const categories = Array.isArray(result.categories)
        ? result.categories.filter(
            (category): category is { category: string; amount: number } =>
              typeof category === "object" &&
              category !== null &&
              typeof (category as { category?: unknown }).category === "string" &&
              typeof (category as { amount?: unknown }).amount === "number",
          )
        : [];
      const cats = categories
        .map((category) => `${category.category}: ${formatCurrency(category.amount)}`)
        .join(" · ");
      summary = `Real spending (last ${Number(result.days ?? 0)} days): ${formatCurrency(Number(result.total ?? 0))} across ${Number(result.expenseCount ?? 0)} expense(s).${cats ? `\nTop categories: ${cats}` : ""}`;
    } else if (toolName === "get_balance_overview") {
      const net = Number(result.net ?? 0);
      summary = `You owe: ${formatCurrency(Number(result.totalOwe ?? 0))} · Owed to you: ${formatCurrency(Number(result.totalOwed ?? 0))} · Net: ${net >= 0 ? "+" : "−"}${formatCurrency(Math.abs(net))}`;
    } else {
      const direct = Array.isArray(result.directPayments) ? result.directPayments.length : 0;
      const reminders = Array.isArray(result.reminders) ? result.reminders.length : 0;
      const transfers = Array.isArray(result.autoSettleCandidates)
        ? result.autoSettleCandidates.length
        : 0;
      summary = `Plan: ${direct} direct payment(s), ${reminders} reminder(s), ${transfers} Auto Settle candidate(s).\n${result.note}`;
    }
    setMessages((prev) => [
      ...prev,
      {
        id: `t-${Date.now()}`,
        role: "assistant",
        content: summary,
        toolsUsed: [{ name: toolName, args: {}, result }],
      },
    ]);
    void label;
  };

  const configured = statusQuery.data?.configured === true;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 gap-0 overflow-hidden max-h-[85dvh] flex flex-col">
        <DialogHeader className="px-5 py-4 border-b border-border">
          <DialogTitle className="flex items-center gap-2 font-display">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Sparkles size={16} />
            </span>
            Groq Assistant
          </DialogTitle>
          <DialogDescription>
            Read-only expense insights &amp; tool calling using your real SplityPay data.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
          {statusQuery.data && !configured && (
            <div className="rounded-2xl border border-warning/25 bg-warning/10 p-3.5 text-xs space-y-1.5">
              <p className="flex items-center gap-1.5 font-semibold text-warning">
                <AlertCircle size={14} /> Server key not configured yet
              </p>
              <p className="text-muted-foreground">
                Add this to <code className="text-foreground">Splity/.env</code> (server-only, never
                prefix with <code className="text-foreground">VITE_</code>), then restart the dev
                server:
              </p>
              <pre className="rounded-xl bg-background/70 border border-border px-3 py-2 text-[11px] font-mono text-foreground overflow-x-auto">
                GROQ_API_KEY=gsk_your_key_here{"\n"}GROQ_MODEL=openai/gpt-oss-120b
              </pre>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Deterministic tools (work offline too)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {LOCAL_TOOL_PREVIEWS.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => runLocalTool(tool.id, tool.label)}
                  className="glass-pill inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold hover:bg-[var(--surface-hover)]"
                >
                  <Wrench size={12} className="text-primary" />
                  {tool.label}
                </button>
              ))}
            </div>
          </div>

          {messages.length === 0 && (
            <div className="space-y-2 pt-2">
              <p className="text-xs text-muted-foreground">
                {configured
                  ? `Connected to ${statusQuery.data?.model ?? "Groq"}${splitsQuery.isPending && groupIds.length > 0 ? " · syncing splits…" : ""}. Try asking:`
                  : "Once GROQ_API_KEY is set, try asking:"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={!configured || sending}
                    onClick={() => void sendMessage(prompt)}
                    className="rounded-xl border border-border bg-[var(--surface-tint)] px-3 py-1.5 text-left text-xs text-foreground hover:border-[var(--hover-border)] disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={cn(
                "rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed break-words",
                msg.role === "user"
                  ? "ml-8 bg-primary text-primary-foreground font-medium whitespace-pre-wrap"
                  : msg.isError
                    ? "mr-4 border border-warning/30 bg-warning/10 text-warning whitespace-pre-wrap"
                    : "mr-2 border border-border bg-[var(--surface-tint)] text-foreground",
              )}
            >
              {((msg.toolsUsed && msg.toolsUsed.length > 0) || (msg.sourcesCount ?? 0) > 0) && (
                <div className="mb-2 flex flex-wrap gap-1">
                  {(msg.sourcesCount ?? 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                      <Sparkles size={10} /> RAG · {msg.sourcesCount} sources
                    </span>
                  )}
                  {(msg.toolsUsed ?? []).map((t, i) => (
                    <span
                      key={`${t.name}-${i}`}
                      className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary"
                    >
                      <Wrench size={10} /> {t.name}
                    </span>
                  ))}
                </div>
              )}
              {msg.role === "assistant" && !msg.isError ? (
                <AssistantMarkdown content={msg.content} />
              ) : (
                msg.content
              )}
            </div>
          ))}

          {sending && (
            <div className="mr-6 inline-flex items-center gap-2 rounded-2xl border border-border bg-[var(--surface-tint)] px-3.5 py-2 text-xs text-muted-foreground">
              <Loader2 size={13} className="animate-spin text-primary" /> Thinking with Groq tools…
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-border px-4 py-3"
        >
          <input
            id="groq-assistant-input"
            name="groq-prompt"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              configured
                ? "Ask about spending, balances, or drafts…"
                : "Set GROQ_API_KEY in .env to enable chat"
            }
            disabled={!configured || sending}
            className="min-w-0 flex-1 rounded-full border border-border bg-[var(--surface-tint)] px-4 py-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!configured || sending || !input.trim()}
            aria-label="Send message"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-40"
          >
            <Send size={15} />
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
