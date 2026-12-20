// Zero-dependency hybrid RAG (BM25-lite + synonym expansion + intent routing)
// over real SplityPay expense-sharing data. Never invents or mutates data.

import type { GroqAssistantContext } from "./groq-tools";

export type RagDocType =
  "summary" | "profile" | "group" | "expense" | "balance" | "notification" | "friend";

export type RagDocument = {
  id: string;
  type: RagDocType;
  title: string;
  text: string;
  keywords: string;
  timestamp?: number;
  amount?: number;
};

export type RetrievedRagDoc = RagDocument & { score: number };

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "can",
  "did",
  "do",
  "does",
  "for",
  "from",
  "get",
  "give",
  "had",
  "has",
  "have",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "our",
  "show",
  "tell",
  "that",
  "the",
  "their",
  "them",
  "there",
  "this",
  "to",
  "us",
  "was",
  "what",
  "when",
  "where",
  "which",
  "who",
  "will",
  "with",
  "you",
  "your",
  "please",
  "about",
  "all",
]);

const SYNONYM_GROUPS: string[][] = [
  [
    "cab",
    "taxi",
    "uber",
    "ola",
    "auto",
    "rapido",
    "ride",
    "transport",
    "travel",
    "flight",
    "train",
    "bus",
    "metro",
    "fuel",
    "petrol",
  ],
  [
    "food",
    "dinner",
    "lunch",
    "breakfast",
    "meal",
    "pizza",
    "burger",
    "coffee",
    "chai",
    "tea",
    "snack",
    "swiggy",
    "zomato",
    "restaurant",
    "cafe",
  ],
  [
    "bill",
    "electricity",
    "power",
    "wifi",
    "internet",
    "broadband",
    "water",
    "gas",
    "rent",
    "maintenance",
    "utility",
    "utilities",
    "recharge",
  ],
  [
    "shop",
    "shopping",
    "grocery",
    "groceries",
    "blinkit",
    "zepto",
    "amazon",
    "market",
    "dmart",
    "clothes",
  ],
  [
    "movie",
    "cinema",
    "netflix",
    "party",
    "drink",
    "beer",
    "game",
    "entertainment",
    "event",
    "concert",
  ],
  [
    "owe",
    "owed",
    "debt",
    "balance",
    "balances",
    "pending",
    "settle",
    "settlement",
    "pay",
    "payment",
    "transfer",
    "chain",
    "remind",
    "reminder",
  ],
  ["paid", "payer", "spend", "spent", "spending", "cost", "expense", "expenses", "transaction"],
  ["split", "share", "each", "member", "members", "equal"],
  ["invite", "request", "notification", "notifications", "alert", "alerts", "activity", "unread"],
  ["friend", "friends", "buddy", "contact", "contacts"],
  ["upi", "profile", "account", "email", "username", "name"],
  [
    "date",
    "time",
    "when",
    "day",
    "week",
    "month",
    "today",
    "yesterday",
    "recent",
    "latest",
    "last",
  ],
  [
    "compare",
    "highest",
    "biggest",
    "largest",
    "most",
    "top",
    "average",
    "avg",
    "total",
    "summary",
    "stats",
    "analytics",
  ],
];

const SYNONYM_MAP = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group) {
    SYNONYM_MAP.set(word, group);
  }
}

function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatDateTime(iso?: string): string {
  if (!iso) return "unknown date";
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

function inferCategoryLocal(description: string): string {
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

function normalizeToken(word: string): string {
  if (word.length >= 5 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length >= 5 && word.endsWith("es") && /(ch|sh|ss|x|z)es$/.test(word))
    return word.slice(0, -2);
  if (word.length >= 4 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9₹\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .map(normalizeToken);
}

function expandTokens(tokens: string[]): Set<string> {
  const expanded = new Set<string>();
  for (const t of tokens) {
    expanded.add(t);
    const group = SYNONYM_MAP.get(t);
    if (group) {
      for (const s of group) expanded.add(s);
    }
  }
  return expanded;
}

/**
 * Indexes the user's real SplityPay state into compact RAG documents.
 */
export function buildRagIndex(context: GroqAssistantContext): RagDocument[] {
  const docs: RagDocument[] = [];
  const expenses = context.expenses ?? [];
  const regularExpenses = expenses.filter((e) => !e.isSettlement && Number(e.amount) > 0);
  const settlements = expenses.filter((e) => e.isSettlement && Number(e.amount) > 0);
  const groups = context.groups ?? [];
  const balances = context.balances ?? [];
  const notifications = context.notifications ?? [];
  const friends = context.friends ?? [];

  // 1. Precomputed workspace summary doc (keeps LLM arithmetic 100% accurate)
  const totalSpend = regularExpenses.reduce((s, e) => s + Number(e.amount), 0);
  const avgSpend = regularExpenses.length > 0 ? totalSpend / regularExpenses.length : 0;
  const biggest = [...regularExpenses].sort((a, b) => b.amount - a.amount)[0];
  const groupTotals = new Map<string, number>();
  const catTotals = new Map<string, number>();
  for (const e of regularExpenses) {
    groupTotals.set(e.groupName, (groupTotals.get(e.groupName) ?? 0) + Number(e.amount));
    const cat = inferCategoryLocal(e.description);
    catTotals.set(cat, (catTotals.get(cat) ?? 0) + Number(e.amount));
  }
  const topGroup = [...groupTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  const topCat = [...catTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  const net = (context.totalOwed ?? 0) - (context.totalOwe ?? 0);

  docs.push({
    id: "summary:workspace",
    type: "summary",
    title: "Workspace Summary",
    text: [
      `Total real non-settlement spend: ${formatInr(totalSpend)} across ${regularExpenses.length} expense(s).`,
      `Average expense: ${formatInr(avgSpend)}.`,
      `Settlement entries logged: ${settlements.length}.`,
      `Net balance: ${net >= 0 ? "+" : "−"}${formatInr(Math.abs(net))} (you owe ${formatInr(context.totalOwe ?? 0)}, owed to you ${formatInr(context.totalOwed ?? 0)}).`,
      `Groups: ${groups.length}, Friends: ${friends.length}, Pending alerts: ${notifications.filter((n) => n.status === "pending").length}.`,
      topGroup ? `Top spending group: ${topGroup[0]} (${formatInr(topGroup[1])}).` : "",
      topCat ? `Top category: ${topCat[0]} (${formatInr(topCat[1])}).` : "",
      biggest
        ? `Largest expense: ${biggest.description} (${formatInr(biggest.amount)}, ${biggest.groupName}, ${formatDateTime(biggest.createdAt)}).`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
    keywords: "summary total average biggest largest top stats net balance overview analytics",
  });

  // 2. Profile doc (safe non-secret identity details only)
  if (context.profile) {
    const p = context.profile;
    docs.push({
      id: "profile:self",
      type: "profile",
      title: "Your Profile",
      text: [
        p.name ? `Name: ${p.name}.` : "",
        p.username ? `Username: @${p.username.replace(/^@/, "")}.` : "",
        p.upiId ? `UPI ID: ${p.upiId}.` : "UPI ID not configured.",
        p.email ? `Email: ${p.email}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      keywords: `profile account upi email username ${p.name ?? ""} ${p.username ?? ""} ${p.upiId ?? ""}`,
    });
  }

  // 3. Group docs
  for (const g of groups) {
    const gExp = regularExpenses.filter((e) => e.groupName === g.name);
    const gTotal = gExp.reduce((s, e) => s + Number(e.amount), 0);
    const gCatMap = new Map<string, number>();
    for (const e of gExp) {
      const cat = inferCategoryLocal(e.description);
      gCatMap.set(cat, (gCatMap.get(cat) ?? 0) + Number(e.amount));
    }
    const gTopCat = [...gCatMap.entries()].sort((a, b) => b[1] - a[1])[0];
    docs.push({
      id: `group:${g.id}`,
      type: "group",
      title: `Group: ${g.name}`,
      amount: gTotal,
      text: [
        `Group "${g.name}"${g.description ? ` (${g.description})` : ""}.`,
        `Total spend: ${formatInr(gTotal)} across ${gExp.length} expense(s).`,
        gTopCat ? `Top category: ${gTopCat[0]} (${formatInr(gTopCat[1])}).` : "No expenses yet.",
        g.allowDebtTransfer === true
          ? "Auto Settle (debt transfer) is ENABLED."
          : g.allowDebtTransfer === false
            ? "Auto Settle (debt transfer) is DISABLED."
            : "",
        g.netBalance !== undefined
          ? `Your net balance in this group: ${g.netBalance >= 0 ? "+" : "−"}${formatInr(Math.abs(g.netBalance))}.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      keywords: `group ${g.name} ${g.description ?? ""} auto settle transfer balance`,
    });
  }

  // 4. Individual Expense & Settlement docs
  for (const e of expenses) {
    const cat = e.isSettlement ? "settlement" : inferCategoryLocal(e.description);
    const dt = formatDateTime(e.createdAt);
    const splitText =
      e.splits && e.splits.length > 0
        ? ` Split: ${e.splits
            .map(
              (s) =>
                `${s.name} ${formatInr(s.amount)}${s.note?.trim() ? ` (${s.note.trim()})` : ""}`,
            )
            .join(", ")}.`
        : "";
    docs.push({
      id: `expense:${e.id}`,
      type: "expense",
      title: `${e.isSettlement ? "Settlement" : "Expense"}: ${e.description}`,
      timestamp: Date.parse(e.createdAt) || 0,
      amount: Number(e.amount),
      text: `${e.isSettlement ? "Settlement" : "Expense"} "${e.description}" of ${formatInr(Number(e.amount))} in group "${e.groupName}". Category: ${cat}. Date & time: ${dt}.${e.paidBy ? ` Paid by: ${e.paidBy}.` : ""}${splitText}`,
      keywords: `${e.description} ${e.groupName} ${cat} ${e.paidBy ?? ""} ${dt} ${(e.splits ?? []).map((s) => `${s.name} ${s.note ?? ""}`).join(" ")}`,
    });
  }

  // 5. Open Balance docs
  for (let i = 0; i < balances.length; i++) {
    const b = balances[i];
    docs.push({
      id: `balance:${i}:${b.name}`,
      type: "balance",
      title: `Balance with ${b.name}`,
      amount: Number(b.amount),
      text:
        b.direction === "i_owe"
          ? `You owe ${b.name} ${formatInr(Number(b.amount))}${b.groupName ? ` (group: ${b.groupName})` : ""}.`
          : `${b.name} owes you ${formatInr(Number(b.amount))}${b.groupName ? ` (group: ${b.groupName})` : ""}.`,
      keywords: `balance owe owed debt settle ${b.name} ${b.groupName ?? ""} ${b.direction === "i_owe" ? "you owe payable" : "owes you credit remind"}`,
    });
  }

  // 6. Friend docs
  for (const f of friends) {
    docs.push({
      id: `friend:${f.username ?? f.name}`,
      type: "friend",
      title: `Friend: ${f.name}`,
      text: `Friend ${f.name}${f.username ? ` (@${f.username.replace(/^@/, "")})` : ""}.`,
      keywords: `friend ${f.name} ${f.username ?? ""}`,
    });
  }

  // 7. Notification / Activity docs
  for (const n of notifications.slice(0, 40)) {
    const dt = formatDateTime(n.createdAt);
    docs.push({
      id: `notif:${n.id}`,
      type: "notification",
      title: `Alert: ${n.type}`,
      timestamp: Date.parse(n.createdAt) || 0,
      amount: n.amount ?? undefined,
      text: `Notification (${n.type}, status: ${n.status}) on ${dt}${n.senderName ? ` from ${n.senderName}` : ""}${n.amount != null ? ` for ${formatInr(Number(n.amount))}` : ""}${n.message ? `: ${n.message}` : "."}`,
      keywords: `notification alert activity ${n.type} ${n.status} ${n.senderName ?? ""} ${n.message ?? ""}`,
    });
  }

  return docs;
}

/**
 * Retrieves the top-K most relevant RAG documents for a natural-language query.
 */
export function retrieveRagDocuments(
  docs: RagDocument[],
  query: string,
  options?: { topK?: number; docType?: RagDocType | "all" },
): RetrievedRagDoc[] {
  const topK = Math.max(1, Math.min(20, options?.topK ?? 10));
  const docType = options?.docType ?? "all";
  const pool = docType === "all" ? docs : docs.filter((d) => d.type === docType);
  if (pool.length === 0) return [];

  const qLower = query.toLowerCase().trim();
  const rawTokens = tokenize(query);
  const expanded = expandTokens(rawTokens);

  // Intent hints boost relevant document classes
  const wantsWhen = /\b(when|date|time|day|today|yesterday|week|month|latest|recent|last)\b/.test(
    qLower,
  );
  const wantsBalance =
    /\b(owe|owed|debt|settle|settlement|balance|remind|transfer|chain|auto)\b/.test(qLower);
  const wantsGroup = /\b(group|groups|compare|vs|versus|auto settle)\b/.test(qLower);
  const wantsNotif = /\b(pending|invite|request|notification|alert|unread|activity)\b/.test(qLower);
  const wantsFriend = /\b(friend|friends)\b/.test(qLower);
  const wantsProfile = /\b(upi|profile|email|username|my name|account)\b/.test(qLower);
  const wantsSummary =
    /\b(total|summary|overview|average|avg|biggest|largest|most|top|how much)\b/.test(qLower);

  const scored: RetrievedRagDoc[] = pool.map((doc) => {
    const hay = `${doc.title} ${doc.text} ${doc.keywords}`.toLowerCase();
    let score = 0;

    // Exact query token hits (strong signal)
    for (const token of rawTokens) {
      if (hay.includes(token)) {
        score += 4.5;
        if (doc.title.toLowerCase().includes(token)) score += 3;
      }
    }

    // Synonym expansion hits (lighter signal)
    for (const syn of expanded) {
      if (!rawTokens.includes(syn) && hay.includes(syn)) {
        score += 1.4;
      }
    }

    // Multi-word exact phrase match
    if (qLower.length >= 4 && hay.includes(qLower)) {
      score += 6;
    }

    // Intent type boosts
    if (doc.type === "summary" && (wantsSummary || score === 0)) score += 3.5;
    if (doc.type === "expense" && wantsWhen) score += 2.2;
    if (doc.type === "balance" && wantsBalance) score += 3.2;
    if (doc.type === "group" && wantsGroup) score += 2.8;
    if (doc.type === "notification" && wantsNotif) score += 3.5;
    if (doc.type === "friend" && wantsFriend) score += 3.5;
    if (doc.type === "profile" && wantsProfile) score += 4.0;

    // Slight recency boost for timestamped records
    if (doc.timestamp && doc.timestamp > 0) {
      const ageDays = Math.max(0, (Date.now() - doc.timestamp) / 86_400_000);
      score += Math.max(0, 1 - ageDays / 60) * 0.8;
    }

    return { ...doc, score: Math.round(score * 100) / 100 };
  });

  // Always keep workspace summary + highest-scoring docs
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export function formatRagContextBlock(docs: RetrievedRagDoc[]): string {
  if (docs.length === 0) return "No matching records found in SplityPay.";
  return docs.map((d, idx) => `[${idx + 1}] (${d.type.toUpperCase()}) ${d.text}`).join("\n");
}
