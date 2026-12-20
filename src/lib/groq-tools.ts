// Shared types, Groq tool schemas, and deterministic read-only tool executors
// powered strictly by the user's real SplityPay expense-sharing data.

import { buildRagIndex, retrieveRagDocuments, type RagDocType } from "./splity-rag";

export type GroqContextExpense = {
  id: string;
  description: string;
  amount: number;
  groupName: string;
  createdAt: string;
  paidBy?: string;
  isSettlement?: boolean;
  splits?: { name: string; amount: number; note?: string | null }[];
};

export type GroqContextBalance = {
  name: string;
  groupName?: string | null;
  amount: number;
  direction: "i_owe" | "owed_to_me";
};

export type GroqContextGroup = {
  id: string;
  name: string;
  description?: string | null;
  allowDebtTransfer?: boolean;
  netBalance?: number;
};

export type GroqContextNotification = {
  id: string;
  type: string;
  status: string;
  amount?: number | null;
  message?: string | null;
  senderName?: string | null;
  createdAt: string;
};

export type GroqContextFriend = {
  name: string;
  username?: string | null;
};

export type GroqContextProfile = {
  name?: string | null;
  username?: string | null;
  upiId?: string | null;
  email?: string | null;
};

export type GroqContextMember = {
  id?: string;
  name: string;
};

export type GroqAssistantContext = {
  totalOwe: number;
  totalOwed: number;
  groups: GroqContextGroup[];
  balances: GroqContextBalance[];
  expenses: GroqContextExpense[];
  profile?: GroqContextProfile;
  members?: GroqContextMember[];
  friends?: GroqContextFriend[];
  notifications?: GroqContextNotification[];
};

export type GroqChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type GroqToolTrace = {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
};

export type GroqApiResponse = {
  configured: boolean;
  model?: string;
  reply?: string;
  toolsUsed?: GroqToolTrace[];
  sourcesCount?: number;
  error?: string;
  setupHint?: string;
};

export const GROQ_TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "rag_search",
      description:
        "Retrieve the most relevant real SplityPay records across EVERYTHING (workspace summary, profile/UPI, groups, Auto Settle status, expenses with payer & splits, settlements, balances, friends, and pending notifications/invites). Use for open-ended, mixed, or factual questions.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Natural-language search query, e.g. 'who paid hotel', 'pending invites', 'my UPI ID', 'Priya share'.",
          },
          docType: {
            type: "string",
            enum: [
              "all",
              "summary",
              "profile",
              "group",
              "expense",
              "balance",
              "notification",
              "friend",
            ],
            description: "Optional record type filter.",
          },
          topK: {
            type: "number",
            description: "Number of records to retrieve (1-15, default 8).",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "compare_groups",
      description:
        "Compare all real groups side by side: total spend, expense count, top category, Auto Settle status, and your net balance per group.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_spending_summary",
      description:
        "Summarize real group spending over a specified number of recent days (default 30), including total, expense count, and top categories inferred from descriptions.",
      parameters: {
        type: "object",
        properties: {
          days: {
            type: "number",
            description: "Number of recent days to include, e.g. 7, 14, or 30.",
          },
          groupName: {
            type: "string",
            description: "Optional group name substring to filter spending.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_balance_overview",
      description:
        "Return the user's real net balance, total they owe, total owed to them, and open per-person balances.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "suggest_settlement_plan",
      description:
        "Compute the cleanest settlement order and potential Auto Settle pass-through pairs (when the user both owes someone and is owed by someone else).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_expenses",
      description:
        "Search individual real expenses by keyword (description or group name), optional category, or recent days. Returns exact date, time, amount, category, and group for questions like 'when did I spend on cab ride'.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Keyword to match against expense description or group name, e.g. 'cab', 'hotel', 'electricity'.",
          },
          groupName: {
            type: "string",
            description: "Optional group name filter.",
          },
          category: {
            type: "string",
            enum: ["food", "utilities", "shopping", "transport", "entertainment", "other"],
          },
          days: {
            type: "number",
            description:
              "Optional lookback window in days (default: all available cached expenses).",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "parse_expense_draft",
      description:
        "Structure a natural-language expense note into a read-only SplityPay draft (never writes to the database automatically).",
      parameters: {
        type: "object",
        properties: {
          description: { type: "string", description: "Short expense title." },
          amount: { type: "number", description: "Total amount in INR." },
          category: {
            type: "string",
            enum: ["food", "utilities", "shopping", "transport", "entertainment", "other"],
          },
          groupName: { type: "string", description: "Best matching group name if known." },
          splitMode: { type: "string", enum: ["equal", "exact", "custom"] },
          participantNames: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional names explicitly included in parentheses or split text. Use the known member names exactly when possible.",
          },
        },
        required: ["description", "amount"],
      },
    },
  },
] as const;

function inferCategory(description: string): string {
  const d = description.toLowerCase();
  if (
    /food|pizza|burger|dinner|lunch|breakfast|cafe|restaurant|snack|coffee|tea|chai|swiggy|zomato|biryani/.test(
      d,
    )
  )
    return "food";
  if (
    /bill|wifi|electricity|power|water|recharge|utility|gas|rent|maintenance|internet|broadband/.test(
      d,
    )
  )
    return "utilities";
  if (/shopping|grocery|groceries|market|store|clothes|amazon|blinkit|zepto|milk|dmart/.test(d))
    return "shopping";
  if (/cab|uber|ola|auto|taxi|metro|train|flight|fuel|petrol|diesel|travel|bus|rapido/.test(d))
    return "transport";
  if (/movie|cinema|theatre|show|netflix|game|party|pub|club|beer|drink|event|concert/.test(d))
    return "entertainment";
  return "other";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeMemberName(name: string): string {
  return name.trim().replace(/^@/, "").replace(/\s+/g, " ");
}

function cleanLookupName(name: string): string {
  return normalizeMemberName(name).toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitParticipantText(text: string): string[] {
  return text
    .split(/[,/&]|\band\b/gi)
    .map((part) => part.trim().replace(/^[@#]/, ""))
    .filter(Boolean);
}

type ParticipantDetection = {
  matchedNames: string[];
  participantTokens: string[];
  hasExplicitParticipants: boolean;
};

function findMemberMatch(token: string, memberNames: string[]): string | null {
  const query = cleanLookupName(token);
  if (!query) return null;

  const candidates = memberNames
    .map((name) => normalizeMemberName(name))
    .filter(Boolean)
    .map((name) => ({
      name,
      clean: cleanLookupName(name),
      first: cleanLookupName(name).split(" ")[0] ?? "",
    }));

  if (query === "me" || query === "you") {
    return candidates.find((candidate) => candidate.clean === "you")?.name ?? null;
  }

  const exact = candidates.find((candidate) => candidate.clean === query);
  if (exact) return exact.name;

  const firstNameMatches = candidates.filter((candidate) => candidate.first === query);
  if (firstNameMatches.length === 1) return firstNameMatches[0].name;

  const prefixMatches = candidates.filter(
    (candidate) => candidate.clean.startsWith(query) || candidate.first.startsWith(query),
  );
  return prefixMatches.length === 1 ? prefixMatches[0].name : null;
}

export function matchParticipantNames(requestedNames: string[], memberNames: string[]): string[] {
  return Array.from(
    new Set(
      requestedNames
        .map((name) => findMemberMatch(name, memberNames))
        .filter((name): name is string => Boolean(name)),
    ),
  );
}

function detectParticipantMatches(raw: string, memberNames: string[]): ParticipantDetection {
  const parentheticalParts = Array.from(raw.matchAll(/\(([^)]*)\)/g)).map((match) => match[1]);
  const splitClause = raw.match(/\b(?:split|share|shared|between|among|with)\b\s+(.+)$/i)?.[1];
  const explicitFragments = [...parentheticalParts, ...(splitClause ? [splitClause] : [])];
  const explicitTokens = explicitFragments.flatMap(splitParticipantText);

  if (explicitTokens.length > 0) {
    return {
      matchedNames: matchParticipantNames(explicitTokens, memberNames),
      participantTokens: explicitTokens,
      hasExplicitParticipants: true,
    };
  }

  const inlineMatches = memberNames
    .map((name) => normalizeMemberName(name))
    .filter(Boolean)
    .filter((name) => {
      const clean = cleanLookupName(name);
      const first = clean.split(" ")[0] ?? "";
      const pattern =
        clean === "you" ? "(?:you|me)" : `(?:${escapeRegExp(clean)}|${escapeRegExp(first)})`;
      return new RegExp(`(?:^|[^a-z0-9])${pattern}(?=$|[^a-z0-9])`, "i").test(raw);
    });

  return {
    matchedNames: inlineMatches,
    participantTokens: inlineMatches.map((name) => cleanLookupName(name).split(" ")[0] ?? name),
    hasExplicitParticipants: inlineMatches.length > 0,
  };
}

export function cleanExpenseDescription(text: string, participantNames: string[] = []): string {
  let description = text
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:split|share|shared|between|among|with)\b.*$/i, " ");

  for (const name of participantNames) {
    const clean = normalizeMemberName(name);
    const first = clean.split(/\s+/)[0] ?? clean;
    for (const value of new Set([clean, first])) {
      if (!value) continue;
      description = description.replace(new RegExp(`@?\\b${escapeRegExp(value)}\\b`, "gi"), " ");
    }
  }

  return description
    .replace(/[,•–—\-()[\]@]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function executeGroqTool(
  name: string,
  args: Record<string, unknown>,
  context: GroqAssistantContext,
): unknown {
  if (name === "get_spending_summary") {
    const days = Math.max(1, Math.min(365, Number(args.days) || 30));
    const groupFilter =
      typeof args.groupName === "string" ? args.groupName.trim().toLowerCase() : "";
    const cutoff = Date.now() - days * 86_400_000;
    const filtered = (context.expenses ?? []).filter((e) => {
      const ts = Date.parse(e.createdAt);
      if (Number.isNaN(ts) || ts < cutoff) return false;
      if (!Number.isFinite(e.amount) || e.amount <= 0) return false;
      if (groupFilter && !e.groupName.toLowerCase().includes(groupFilter)) return false;
      return true;
    });
    const byCategory = new Map<string, number>();
    let total = 0;
    for (const e of filtered) {
      total += e.amount;
      const cat = inferCategory(e.description);
      byCategory.set(cat, (byCategory.get(cat) ?? 0) + e.amount);
    }
    return {
      days,
      groupFilter: groupFilter || null,
      currency: "INR",
      expenseCount: filtered.length,
      total: round2(total),
      categories: [...byCategory.entries()]
        .map(([category, amount]) => ({ category, amount: round2(amount) }))
        .sort((a, b) => b.amount - a.amount),
      recent: filtered.slice(0, 5).map((e) => ({
        description: e.description,
        amount: round2(e.amount),
        groupName: e.groupName,
        category: inferCategory(e.description),
        date: formatDateTime(e.createdAt),
        createdAt: e.createdAt,
      })),
    };
  }

  if (name === "get_balance_overview") {
    const net = round2((context.totalOwed ?? 0) - (context.totalOwe ?? 0));
    return {
      currency: "INR",
      totalOwe: round2(context.totalOwe ?? 0),
      totalOwed: round2(context.totalOwed ?? 0),
      net,
      status: net < -0.005 ? "you_owe" : net > 0.005 ? "owed_to_you" : "settled",
      balances: (context.balances ?? []).slice(0, 12).map((b) => ({
        ...b,
        amount: round2(b.amount),
      })),
    };
  }

  if (name === "suggest_settlement_plan") {
    const iOwe = (context.balances ?? [])
      .filter((b) => b.direction === "i_owe" && b.amount > 0.009)
      .sort((a, b) => b.amount - a.amount);
    const owedToMe = (context.balances ?? [])
      .filter((b) => b.direction === "owed_to_me" && b.amount > 0.009)
      .sort((a, b) => b.amount - a.amount);

    const autoSettleCandidates: {
      fromDebtor: string;
      toCreditor: string;
      amount: number;
      groupName?: string | null;
    }[] = [];

    for (const debt of iOwe) {
      const match = owedToMe.find(
        (c) =>
          c.name !== debt.name &&
          (!debt.groupName || !c.groupName || debt.groupName === c.groupName),
      );
      if (match) {
        autoSettleCandidates.push({
          fromDebtor: match.name,
          toCreditor: debt.name,
          amount: round2(Math.min(debt.amount, match.amount)),
          groupName: debt.groupName ?? match.groupName ?? null,
        });
      }
    }

    return {
      currency: "INR",
      directPayments: iOwe.map((b) => ({
        payTo: b.name,
        amount: round2(b.amount),
        groupName: b.groupName ?? null,
      })),
      reminders: owedToMe.map((b) => ({
        remind: b.name,
        amount: round2(b.amount),
        groupName: b.groupName ?? null,
      })),
      autoSettleCandidates,
      note:
        iOwe.length === 0 && owedToMe.length === 0
          ? "All settled up."
          : iOwe.length === 0
            ? "You do not owe anyone right now; you can send reminders for open credits."
            : "Review suggestions before confirming any payment or debt transfer.",
    };
  }

  if (name === "search_expenses") {
    const q = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
    const groupFilter =
      typeof args.groupName === "string" ? args.groupName.trim().toLowerCase() : "";
    const categoryFilter =
      typeof args.category === "string" ? args.category.trim().toLowerCase() : "";
    const days = Number(args.days);
    const cutoff =
      Number.isFinite(days) && days > 0 ? Date.now() - Math.min(3650, days) * 86_400_000 : null;

    const matches = (context.expenses ?? [])
      .filter((e) => {
        const ts = Date.parse(e.createdAt);
        if (Number.isNaN(ts)) return false;
        if (cutoff !== null && ts < cutoff) return false;
        if (groupFilter && !e.groupName.toLowerCase().includes(groupFilter)) return false;
        if (categoryFilter && inferCategory(e.description) !== categoryFilter) return false;
        if (q) {
          const hay = `${e.description} ${e.groupName}`.toLowerCase();
          const tokens = q.split(/\s+/).filter(Boolean);
          if (!tokens.every((t) => hay.includes(t))) return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return {
      query: q || null,
      matchCount: matches.length,
      currency: "INR",
      expenses: matches.slice(0, 15).map((e) => ({
        description: e.description,
        amount: round2(e.amount),
        groupName: e.groupName,
        category: e.isSettlement ? "settlement" : inferCategory(e.description),
        date: formatDateTime(e.createdAt),
        createdAt: e.createdAt,
        paidBy: e.paidBy ?? null,
        isSettlement: !!e.isSettlement,
        splits: e.splits ?? [],
      })),
    };
  }

  if (name === "rag_search") {
    const query = typeof args.query === "string" ? args.query : "";
    const docType = (typeof args.docType === "string" ? args.docType : "all") as RagDocType | "all";
    const topK = Math.max(1, Math.min(15, Number(args.topK) || 8));
    const docs = buildRagIndex(context);
    const hits = retrieveRagDocuments(docs, query, { docType, topK });
    return {
      query,
      docType,
      totalIndexed: docs.length,
      hitCount: hits.length,
      hits: hits.map((h) => ({
        id: h.id,
        type: h.type,
        title: h.title,
        text: h.text,
        score: h.score,
      })),
    };
  }

  if (name === "compare_groups") {
    const regular = (context.expenses ?? []).filter((e) => !e.isSettlement && Number(e.amount) > 0);
    const rows = (context.groups ?? [])
      .map((g) => {
        const gExp = regular.filter((e) => e.groupName === g.name);
        const total = round2(gExp.reduce((s, e) => s + Number(e.amount), 0));
        const catMap = new Map<string, number>();
        for (const e of gExp) {
          const cat = inferCategory(e.description);
          catMap.set(cat, (catMap.get(cat) ?? 0) + Number(e.amount));
        }
        const topCat = [...catMap.entries()].sort((a, b) => b[1] - a[1])[0];
        return {
          groupName: g.name,
          totalSpent: total,
          expenseCount: gExp.length,
          topCategory: topCat ? topCat[0] : null,
          netBalance: g.netBalance !== undefined ? round2(g.netBalance) : null,
          autoSettleEnabled: g.allowDebtTransfer ?? null,
        };
      })
      .sort((a, b) => b.totalSpent - a.totalSpent);

    return {
      currency: "INR",
      groupCount: rows.length,
      groups: rows,
    };
  }

  if (name === "parse_expense_draft") {
    const requestedParticipantNames = Array.isArray(args.participantNames)
      ? args.participantNames.filter((value): value is string => typeof value === "string")
      : [];
    const matchedParticipantNames = matchParticipantNames(
      requestedParticipantNames,
      (context.members ?? []).map((member) => member.name),
    );
    const rawDescription = String(args.description ?? "").trim() || "Shared expense";
    const cleanedDescription = cleanExpenseDescription(rawDescription, matchedParticipantNames);
    const description = cleanedDescription
      ? cleanedDescription.charAt(0).toUpperCase() + cleanedDescription.slice(1)
      : "Shared expense";
    const amount = round2(Math.max(0, Number(args.amount) || 0));
    const category = typeof args.category === "string" ? args.category : inferCategory(description);
    const groupMatch =
      typeof args.groupName === "string"
        ? context.groups.find((g) =>
            g.name.toLowerCase().includes(args.groupName!.toString().toLowerCase()),
          )
        : undefined;
    return {
      readOnlyDraft: true,
      description,
      amount,
      currency: "INR",
      category,
      groupId: groupMatch?.id ?? null,
      groupName: groupMatch?.name ?? (typeof args.groupName === "string" ? args.groupName : null),
      splitMode: typeof args.splitMode === "string" ? args.splitMode : "equal",
      participantNames: matchedParticipantNames,
    };
  }

  return { error: `Unknown tool: ${name}` };
}

export type AnalysisPeriod = "today" | "week" | "month";

export type LocalExpenseDraft = {
  description: string;
  amount: string;
  category: string;
  groupId: string | null;
  groupName: string | null;
  matchedParticipantNames: string[];
  hasExplicitParticipants: boolean;
  splitMode: "equal" | "amount" | "percentage";
};

export function detectChatExpenseAmount(text: string): number | null {
  const cleaned = text.replace(/,/g, "");
  // Match explicit currency hints first: ₹450, rs 450, inr 450, 450 rs, paid 450, spent 450
  const explicit =
    cleaned.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i) ??
    cleaned.match(/(\d+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|rupees?|bucks?)/i) ??
    cleaned.match(/(?:paid|spent|cost|bill|total|split)\s+(?:of\s+)?(\d+(?:\.\d{1,2})?)/i);
  if (!explicit) return null;
  const val = Number(explicit[1]);
  if (!Number.isFinite(val) || val <= 0 || val > 10_000_000) return null;
  return round2(val);
}

export function parseLocalExpenseDraft(
  text: string,
  groups: GroqContextGroup[] = [],
  memberNames: string[] = [],
): LocalExpenseDraft {
  const raw = text.trim();
  const amountNum =
    detectChatExpenseAmount(raw) ??
    (() => {
      const m = raw.replace(/,/g, "").match(/\b(\d+(?:\.\d{1,2})?)\b/);
      const v = m ? Number(m[1]) : 0;
      return Number.isFinite(v) && v > 0 && v < 10_000_000 ? round2(v) : 0;
    })();

  const lower = raw.toLowerCase();
  const groupMatch = groups.find((g) => lower.includes(g.name.toLowerCase())) ?? null;

  const participantDetection = detectParticipantMatches(raw, memberNames);

  // Strip currency, amount, filler words, matched group name & "with ..." suffix for a clean title
  let desc = raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:split|share|shared|between|among|with)\b.*$/i, " ")
    .replace(/(?:₹|rs\.?|inr)\s*\d[\d,]*(?:\.\d{1,2})?/gi, " ")
    .replace(/\b\d[\d,]*(?:\.\d{1,2})?\s*(?:rs\.?|inr|rupees?|bucks?)?\b/gi, " ")
    .replace(
      /\b(?:split|equally|equal|between|among|with|paid|spent|for|on|in|and|my|the|a|an)\b/gi,
      " ",
    );
  if (groupMatch) {
    desc = desc.replace(
      new RegExp(groupMatch.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
      " ",
    );
  }
  desc = cleanExpenseDescription(desc, [
    ...participantDetection.matchedNames,
    ...participantDetection.participantTokens,
  ]);
  const description = desc ? desc.charAt(0).toUpperCase() + desc.slice(1) : "Shared expense";

  return {
    description,
    amount: amountNum > 0 ? String(amountNum) : "",
    category: inferCategory(raw),
    groupId: groupMatch?.id ?? null,
    groupName: groupMatch?.name ?? null,
    matchedParticipantNames: participantDetection.matchedNames,
    hasExplicitParticipants: participantDetection.hasExplicitParticipants,
    splitMode: "equal",
  };
}

/**
 * Splits a one-line batch note (separated by `;`, newlines, or top-level commas
 * where each segment contains an amount) into reviewable expense drafts.
 * Shared trailing participants/group are inherited by items that omit them.
 */
export function parseLocalExpenseDrafts(
  text: string,
  groups: GroqContextGroup[] = [],
  memberNames: string[] = [],
): LocalExpenseDraft[] {
  const raw = text.trim();
  if (!raw) return [];

  // 1. Explicit semicolon / newline split
  let segments = raw
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // 2. If single line without semicolons, split on top-level commas (outside parens)
  //    only when at least 2 resulting segments carry an amount.
  if (segments.length === 1) {
    const topLevelParts: string[] = [];
    let current = "";
    let depth = 0;
    for (const ch of segments[0]) {
      if (ch === "(" || ch === "[") depth += 1;
      else if ((ch === ")" || ch === "]") && depth > 0) depth -= 1;
      if (ch === "," && depth === 0) {
        if (current.trim()) topLevelParts.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    if (current.trim()) topLevelParts.push(current.trim());

    const withAmounts = topLevelParts.filter((p) => /\d/.test(p));
    if (topLevelParts.length >= 2 && withAmounts.length >= 2) {
      // Merge trailing non-numeric participant fragment (e.g. ", Priya") onto previous item
      const merged: string[] = [];
      for (const part of topLevelParts) {
        if (!/\d/.test(part) && merged.length > 0) {
          merged[merged.length - 1] = `${merged[merged.length - 1]}, ${part}`;
        } else {
          merged.push(part);
        }
      }
      segments = merged;
    }
  }

  const drafts = segments
    .slice(0, 12)
    .map((seg) => parseLocalExpenseDraft(seg, groups, memberNames))
    .filter((d) => Boolean(d.amount) || d.description !== "Shared expense");

  if (drafts.length === 0) return [parseLocalExpenseDraft(raw, groups, memberNames)];

  // Only inherit shared participants if the last item specifies participants and earlier ones omit them
  const sharedParticipants =
    [...drafts].reverse().find((d) => d.matchedParticipantNames.length > 0)
      ?.matchedParticipantNames ?? [];
  const hasAnyExplicitPerItem =
    drafts.filter((d) => d.matchedParticipantNames.length > 0).length >= 2;
  const sharedGroup = drafts.find((d) => d.groupId) ?? null;

  return drafts.map((d) => ({
    ...d,
    matchedParticipantNames:
      d.matchedParticipantNames.length > 0
        ? d.matchedParticipantNames
        : !hasAnyExplicitPerItem && sharedParticipants.length > 0
          ? sharedParticipants
          : [],
    hasExplicitParticipants:
      d.hasExplicitParticipants || (!hasAnyExplicitPerItem && sharedParticipants.length > 0),
    groupId: d.groupId ?? sharedGroup?.groupId ?? null,
    groupName: d.groupName ?? sharedGroup?.groupName ?? null,
  }));
}

export type PeriodAnalysis = {
  period: AnalysisPeriod;
  periodLabel: string;
  totalSpent: number;
  expenseCount: number;
  topCategory: { category: string; amount: number; sharePct: number } | null;
  topGroup: { name: string; amount: number } | null;
  netBalance: number;
  totalOwe: number;
  totalOwed: number;
  openCount: number;
  chainCount: number;
  advice: string[];
};

const PERIOD_DAYS: Record<AnalysisPeriod, number> = {
  today: 1,
  week: 7,
  month: 30,
};

const PERIOD_LABELS: Record<AnalysisPeriod, string> = {
  today: "Today",
  week: "This week",
  month: "This month",
};

const formatInr = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(n);

export function analyzePeriodExpenses(
  expenses: { description: string; amount: number; group_id: string; created_at: string }[],
  groupNames: Map<string, string>,
  iOwe: { name: string; amount: number; groupName?: string | null }[],
  owedToMe: { name: string; amount: number; groupName?: string | null }[],
  period: AnalysisPeriod,
): PeriodAnalysis {
  const now = new Date();
  const start = new Date(now);
  if (period === "today") {
    start.setHours(0, 0, 0, 0);
  } else {
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (PERIOD_DAYS[period] - 1));
  }

  const byCategory = new Map<string, number>();
  const byGroup = new Map<string, number>();
  let totalSpent = 0;
  let expenseCount = 0;

  for (const e of expenses) {
    const dt = new Date(e.created_at);
    const amount = Number(e.amount);
    if (Number.isNaN(dt.getTime()) || dt < start || !Number.isFinite(amount) || amount <= 0)
      continue;
    totalSpent += amount;
    expenseCount += 1;
    const cat = inferCategory(e.description);
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + amount);
    const gName = groupNames.get(e.group_id) ?? "Group";
    byGroup.set(gName, (byGroup.get(gName) ?? 0) + amount);
  }

  const sortedCats = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const topCategory =
    sortedCats.length > 0 && totalSpent > 0
      ? {
          category: sortedCats[0][0],
          amount: round2(sortedCats[0][1]),
          sharePct: Math.round((sortedCats[0][1] / totalSpent) * 100),
        }
      : null;

  const sortedGroups = [...byGroup.entries()].sort((a, b) => b[1] - a[1]);
  const topGroup =
    sortedGroups.length > 0
      ? { name: sortedGroups[0][0], amount: round2(sortedGroups[0][1]) }
      : null;

  const totalOwe = round2(iOwe.reduce((s, b) => s + b.amount, 0));
  const totalOwed = round2(owedToMe.reduce((s, b) => s + b.amount, 0));
  const netBalance = round2(totalOwed - totalOwe);
  const openCount = iOwe.length + owedToMe.length;

  let chainCount = 0;
  for (const d of iOwe) {
    if (
      owedToMe.some(
        (c) => c.name !== d.name && (!d.groupName || !c.groupName || d.groupName === c.groupName),
      )
    ) {
      chainCount += 1;
    }
  }

  const advice: string[] = [];
  if (expenseCount === 0) {
    advice.push(
      `No shared expenses logged ${period === "today" ? "today" : `in the last ${PERIOD_DAYS[period]} days`} — nice quiet stretch.`,
    );
  } else if (topCategory && topGroup) {
    advice.push(
      `${topCategory.category.charAt(0).toUpperCase() + topCategory.category.slice(1)} drives ${topCategory.sharePct}% of ${PERIOD_LABELS[period].toLowerCase()} spend (${formatInr(topCategory.amount)}), led by ${topGroup.name}.`,
    );
  }

  if (chainCount > 0) {
    advice.push(
      `Auto Settle opportunity: ${chainCount} debt chain(s) can be passed through instead of making two separate payments.`,
    );
  } else if (iOwe.length > 0) {
    const biggest = [...iOwe].sort((a, b) => b.amount - a.amount)[0];
    advice.push(
      `Clear ${biggest.name} (${formatInr(biggest.amount)}) first to shrink your open payables fastest.`,
    );
  } else if (owedToMe.length > 0) {
    const biggest = [...owedToMe].sort((a, b) => b.amount - a.amount)[0];
    advice.push(
      `You owe nothing right now — send a gentle reminder to ${biggest.name} (${formatInr(biggest.amount)}).`,
    );
  } else {
    advice.push("Every group balance is completely settled.");
  }

  return {
    period,
    periodLabel: PERIOD_LABELS[period],
    totalSpent: round2(totalSpent),
    expenseCount,
    topCategory,
    topGroup,
    netBalance,
    totalOwe,
    totalOwed,
    openCount,
    chainCount,
    advice,
  };
}
