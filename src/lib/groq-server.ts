import {
  executeGroqTool,
  GROQ_TOOL_DEFINITIONS,
  type GroqApiResponse,
  type GroqAssistantContext,
  type GroqChatMessage,
  type GroqToolTrace,
} from "./groq-tools";
import { buildRagIndex, formatRagContextBlock, retrieveRagDocuments } from "./splity-rag";

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const MAX_TOOL_ROUNDS = 4;

const SETUP_HINT =
  "Add GROQ_API_KEY (server-only, never VITE_GROQ_API_KEY) to Splity/.env and restart the dev server.";

function json(payload: GroqApiResponse, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function readLocalDotEnv(key: string): Promise<string | undefined> {
  try {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const envPath = path.resolve(process.cwd(), ".env");
    if (!fs.existsSync(envPath)) return undefined;
    const content = fs.readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const k = line.slice(0, eq).trim();
      if (k !== key) continue;
      const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      return v || undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function getEnv(key: string): Promise<string | undefined> {
  if (typeof process !== "undefined" && process.env?.[key]) {
    return process.env[key];
  }
  return readLocalDotEnv(key);
}

type UpstreamMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }[];
};

export async function handleGroqRequest(request: Request): Promise<Response> {
  const apiKey = await getEnv("GROQ_API_KEY");
  const model = (await getEnv("GROQ_MODEL")) || DEFAULT_GROQ_MODEL;

  if (request.method === "GET") {
    return json({
      configured: Boolean(apiKey),
      model,
      setupHint: apiKey ? undefined : SETUP_HINT,
    });
  }

  if (request.method !== "POST") {
    return json({ configured: Boolean(apiKey), error: "Method not allowed" }, 405);
  }

  if (!apiKey) {
    return json(
      {
        configured: false,
        model,
        error: "Groq API key is not configured on the server.",
        setupHint: SETUP_HINT,
      },
      503,
    );
  }

  let body: { messages?: GroqChatMessage[]; context?: GroqAssistantContext };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ configured: true, error: "Invalid JSON body" }, 400);
  }

  const incomingMessages = Array.isArray(body.messages) ? body.messages.slice(-10) : [];
  if (incomingMessages.length === 0) {
    return json({ configured: true, error: "Provide at least one message." }, 400);
  }

  const context: GroqAssistantContext = {
    totalOwe: Number(body.context?.totalOwe ?? 0),
    totalOwed: Number(body.context?.totalOwed ?? 0),
    groups: Array.isArray(body.context?.groups) ? body.context!.groups.slice(0, 50) : [],
    balances: Array.isArray(body.context?.balances) ? body.context!.balances.slice(0, 50) : [],
    expenses: Array.isArray(body.context?.expenses) ? body.context!.expenses.slice(0, 120) : [],
    profile: body.context?.profile,
    friends: Array.isArray(body.context?.friends) ? body.context!.friends.slice(0, 50) : [],
    notifications: Array.isArray(body.context?.notifications) ? body.context!.notifications.slice(0, 40) : [],
  };

  // Automatic RAG retrieval grounded on the latest user message
  const lastUserMsg = [...incomingMessages].reverse().find((m) => m.role === "user")?.content ?? "";
  const ragIndex = buildRagIndex(context);
  const retrievedDocs = retrieveRagDocuments(ragIndex, lastUserMsg, { topK: 8 });
  const ragBlock = formatRagContextBlock(retrievedDocs);

  const conversation: UpstreamMessage[] = [
    {
      role: "system",
      content: [
        "You are SplityPay's intelligent RAG expense-sharing assistant.",
        "Below is real data retrieved specifically from the user's SplityPay account (<retrieved_context>).",
        "Answer questions about expenses, dates/times, payers, splits, groups, Auto Settle, balances, settlements, friends, notifications/invites, profile/UPI, comparisons, totals, and averages using <retrieved_context> and the provided tools.",
        "Call rag_search, search_expenses, compare_groups, get_spending_summary, get_balance_overview, suggest_settlement_plan, or parse_expense_draft whenever you need exact filtering, comparisons, or verification.",
        "Format INR amounts with the ₹ symbol and en-IN comma grouping.",
        "Keep answers concise and readable using clean Markdown (short bold headings, bullet points, or compact Markdown tables without extra space padding).",
        "STRICT GROUNDING: Never invent numbers, dates, timestamps, names, forecasts, or banking data not present in <retrieved_context> or tool results. If something is missing, say so plainly.",
        "Never claim you saved an expense or sent a payment — all writes require explicit user confirmation inside SplityPay.",
        `\n<retrieved_context>\n${ragBlock}\n</retrieved_context>`,
      ].join("\n"),
    },
    ...incomingMessages.map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: String(m.content ?? "").slice(0, 1500),
    })),
  ];

  const toolsUsed: GroqToolTrace[] = [];

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const upstream = await fetch(GROQ_ENDPOINT, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: conversation,
          tools: GROQ_TOOL_DEFINITIONS,
          tool_choice: "auto",
          temperature: 0.2,
          max_tokens: 768,
        }),
      });

      if (!upstream.ok) {
        const text = await upstream.text();
        return json(
          {
            configured: true,
            model,
            error: `Groq API error (${upstream.status}): ${text.slice(0, 240)}`,
          },
          upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
        );
      }

      const data = (await upstream.json()) as {
        choices?: { message?: UpstreamMessage }[];
      };
      const message = data.choices?.[0]?.message;
      if (!message) {
        return json({ configured: true, model, error: "Empty response from Groq." }, 502);
      }

      conversation.push(message);

      if (!message.tool_calls || message.tool_calls.length === 0) {
        return json({
          configured: true,
          model,
          reply: message.content ?? "",
          toolsUsed,
          sourcesCount: retrievedDocs.length,
        });
      }

      for (const call of message.tool_calls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = call.function.arguments ? JSON.parse(call.function.arguments) : {};
        } catch {
          parsedArgs = {};
        }
        const result = executeGroqTool(call.function.name, parsedArgs, context);
        toolsUsed.push({ name: call.function.name, args: parsedArgs, result });
        conversation.push({
          role: "tool",
          tool_call_id: call.id,
          name: call.function.name,
          content: JSON.stringify(result),
        });
      }
    }

    // Final synthesis call without further tool recursion
    const finalRes = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: conversation,
        temperature: 0.2,
        max_tokens: 512,
      }),
    });

    if (!finalRes.ok) {
      const text = await finalRes.text();
      return json(
        { configured: true, model, error: `Groq API error (${finalRes.status}): ${text.slice(0, 240)}` },
        502,
      );
    }

    const finalData = (await finalRes.json()) as {
      choices?: { message?: { content?: string | null } }[];
    };

    return json({
      configured: true,
      model,
      reply: finalData.choices?.[0]?.message?.content ?? "",
      toolsUsed,
      sourcesCount: retrievedDocs.length,
    });
  } catch (err) {
    return json(
      {
        configured: true,
        model,
        error: err instanceof Error ? err.message : "Failed to reach Groq API.",
      },
      502,
    );
  }
}
